/** Clave para contar por IP. Las IPv6 se agrupan por /64, que es lo que recibe cada conexión. */
export function claveIp(ip: string | null) {
  if (!ip) return 'local'
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^::ffff:/i, '')
  const [inicio, fin] = ip.toLowerCase().split('::')
  const grupos = inicio ? inicio.split(':') : []
  if (fin !== undefined) {
    const cola = fin ? fin.split(':') : []
    while (grupos.length + cola.length < 8) grupos.push('0')
    grupos.push(...cola)
  }
  return grupos
    .slice(0, 4)
    .map((grupo) => grupo.replace(/^0+(?=.)/, ''))
    .join(':')
}

/** El /48 de una clave IPv6. Es fácil tener uno entero, con 65.536 redes /64 que contarían por separado. */
export const claveRed = (clave: string) =>
  clave.includes(':') ? clave.split(':', 3).join(':') : undefined
