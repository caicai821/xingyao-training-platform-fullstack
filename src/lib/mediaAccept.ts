/** 校验文件是否匹配 input 的 accept 值（支持 `image/*`、`.png` 与精确 MIME）。 */
export function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
  if (!tokens.length) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return tokens.some((token) => {
    if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1))
    if (token.startsWith('.')) return name.endsWith(token)
    return type === token
  })
}
