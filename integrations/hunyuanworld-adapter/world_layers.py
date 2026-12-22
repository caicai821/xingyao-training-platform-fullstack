"""为需要分层的场景准备前景和天空，网格重建由另一个进程完成。"""

from __future__ import annotations

import argparse
import gc
import sys
from pathlib import Path

import torch

sys.path.insert(0, str(Path.cwd()))
from hy3dworld import LayerDecomposition
from hy3dworld.models import FluxFillPipeline
from hy3dworld.utils import inpaint_utils, layer_utils


class _LazyLayers(LayerDecomposition):
    def __init__(self, args: argparse.Namespace) -> None:
        self._loading_components = True
        super().__init__(args)
        self._loading_components = False

    def _ensure_inpaint(self, kind: str) -> None:
        if not self._loading_components:
            super()._ensure_inpaint(kind)


def _load_two_gpu_sky(model_path: str, lora_path: str, subfolder: str) -> FluxFillPipeline:
    from accelerate import cpu_offload, dispatch_model, infer_auto_device_map

    first_device = torch.device('cuda:0')
    gib = 1024 ** 3
    pipeline = FluxFillPipeline.from_pretrained(model_path, torch_dtype=torch.bfloat16)
    pipeline.load_lora_weights(lora_path, subfolder=subfolder, weight_name='lora.safetensors',
                               torch_dtype=torch.bfloat16)
    pipeline.fuse_lora()
    pipeline.unload_lora_weights()

    transformer = pipeline.transformer
    weight_size = sum(weight.numel() * weight.element_size() for weight in transformer.parameters())
    device_map = infer_auto_device_map(
        transformer,
        max_memory={
            0: min(weight_size // 2 + gib, torch.cuda.mem_get_info(0)[0] - 6 * gib),
            1: torch.cuda.mem_get_info(1)[0] - 4 * gib,
        },
        no_split_module_classes=['FluxTransformerBlock', 'FluxSingleTransformerBlock'],
    )
    if set(device_map.values()) != {0, 1}:
        raise RuntimeError('两张显卡的剩余显存不足以常驻天空去噪模型')
    pipeline.transformer = dispatch_model(transformer, device_map, main_device=first_device)
    pipeline.vae.to(first_device)
    # 文本编码器只在准备提示词时使用，去噪 Transformer 在整个循环中留在两张卡上。
    for encoder in (pipeline.text_encoder, pipeline.text_encoder_2):
        if encoder is not None:
            cpu_offload(encoder, execution_device=first_device)
    print('天空去噪 Transformer 已分层加载到两张显卡', flush=True)
    return pipeline


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--image_path', type=Path, required=True)
    parser.add_argument('--output_path', type=Path, required=True)
    parser.add_argument('--classes', choices=('indoor', 'outdoor'), required=True)
    parser.add_argument('--labels_fg1', nargs='+', default=[])
    parser.add_argument('--labels_fg2', nargs='+', default=[])
    parser.add_argument('--cache', action='store_true')
    parser.add_argument('--shard-sky', action='store_true')
    args = parser.parse_args()

    # 复用服务器模型仓库的前景加载与补绘实现。
    if not hasattr(LayerDecomposition, '_ensure_inpaint'):
        raise RuntimeError('当前 HunyuanWorld 缺少适配器使用的补绘模型加载入口')
    layers = _LazyLayers(args)
    params = {
        'scale': layers.scale, 'seed': layers.seed, 'threshold': layers.threshold,
        'ratio': layers.ratio, 'strength': layers.strength, 'dilation_size': layers.dilation_size,
        'cfg_scale': layers.cfg_scale, 'prompt_config': layers.prompt_config, 'cache': args.cache,
    }
    output = str(args.output_path)
    fg1 = [{'image_path': str(args.image_path), 'output_path': output,
            'labels': args.labels_fg1, 'class': args.classes}]
    fg2 = [{'image_path': str(args.output_path / 'remove_fg1_image.png'), 'output_path': output,
            'labels': args.labels_fg2, 'class': args.classes}]

    with torch.autocast('cuda', dtype=torch.bfloat16):
        if args.labels_fg1 or args.labels_fg2:
            layers._ensure_inpaint('fg')
        models = (layers.sr_model, layers.zim_predictor, layers.gd_processor, layers.gd_model,
                  layers.inpaint_fg_model)
        layer_utils.remove_fg1_pipeline(fg1, *models, params)
        layer_utils.remove_fg2_pipeline(fg2, *models, params)
        if args.classes == 'indoor':
            return
        sky = layer_utils.SkyPipeline(params)
        sky._process_super_resolution(fg2, layers.sr_model)
        sky._process_segmentation(fg2, layers.zim_predictor, layers.gd_processor, layers.gd_model)

    if not (args.output_path / 'sky_mask.png').is_file():
        return
    sky_checkpoints = (layers.inpaint_model, layers.inpaint_sky_lora, 'HunyuanWorld-PanoInpaint-Sky')
    # 进入天空补绘前，释放分割、超分和前景模型占用的显存。
    del layers, models
    gc.collect()
    torch.cuda.empty_cache()
    sky_model = (
        _load_two_gpu_sky(*sky_checkpoints)
        if args.shard_sky else
        inpaint_utils.build_inpaint_model(*sky_checkpoints, device=0, sequential=True)
    )
    with torch.autocast('cuda', dtype=torch.bfloat16):
        sky._process_inpainting(fg2, sky_model)
    if not (args.output_path / 'sky_image.png').is_file():
        raise RuntimeError('天空补绘没有生成天空图层')


if __name__ == '__main__':
    main()
