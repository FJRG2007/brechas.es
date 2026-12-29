import { afterAll, beforeEach, expect, mock, test } from 'bun:test'

const usos = new Map<string, number>()
const rafagas = new Set<string>()
mock.module('cloudflare:workers', () => ({
  env: {
    BUSQUEDAS: {
      limit: async ({ key }: { key: string }) => {
        rafagas.add(key)
        return { success: true }
      },
    },
  },
  exports: {
    Limite: {
      getByName: (nombre: string) => ({
        permitir: async (maximo: number) => {
          const previos = usos.get(nombre) ?? 0
          if (previos >= maximo) return false
          usos.set(nombre, previos + 1)
          return true
        },
      }),
    },
  },
}))
const { limiteBusquedas, permitir } = await import('../src/data/abuso')
beforeEach(() => {
  usos.clear()
  rafagas.clear()
})
afterAll(() => mock.restore())

const desde = (ip: string) =>
  new Request('https://brechas.es/mcp', { headers: { 'CF-Connecting-IP': ip } })

test('cambiar de /64 dentro de un /48 no da avisos sin fin', async () => {
  let aceptados = 0
  for (let red = 0; red < 60; red++)
    if (await permitir(desde(`2001:db8:1:${red.toString(16)}::1`), 'aviso')) aceptados++
  expect(aceptados).toBe(50)
  expect(await permitir(desde('2001:db8:2::1'), 'aviso')).toBe(true)
  expect(await permitir(desde('192.0.2.1'), 'aviso')).toBe(true)
})

test('el cupo diario y el del minuto de /mcp también cuentan el /48', async () => {
  let aceptadas = 0
  for (let red = 0; red < 11; red++)
    for (let i = 0; i < 100; i++)
      if (!(await limiteBusquedas(desde(`2001:db8:1:${red.toString(16)}::1`)))) aceptadas++
  expect(aceptadas).toBe(1000)
  expect(await limiteBusquedas(desde('2001:db8:1:ff::1'))).toBe('dia')
  expect([...rafagas]).toEqual(['2001:db8:1'])
  expect(await limiteBusquedas(desde('2001:db8:2::1'))).toBeUndefined()
})

test('una /64 sigue teniendo su propio límite y no gasta el del /48 al pasarlo', async () => {
  for (let i = 0; i < 20; i++) await permitir(desde('2001:db8:1::1'), 'aviso')
  expect(Object.fromEntries(usos)).toEqual({ 'aviso:2001:db8:1:0': 5, 'aviso:2001:db8:1': 5 })
})
