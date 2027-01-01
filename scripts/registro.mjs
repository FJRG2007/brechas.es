import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { ejecutarCf } from './cf.mjs'
import { config, conCuenta } from './config.mjs'

// La compilación queda ligada a la misma versión que las páginas estáticas.
const sqlVersion =
  "SELECT id || ' ' || applied_at version, name FROM d1_migrations ORDER BY id DESC LIMIT 1"
const consultas = [
  'SELECT b.*, b.rowid AS alta, e.nombre FROM brechas b JOIN empresas e ON e.id = b.empresa ORDER BY b.fecha DESC, b.rowid DESC',
  'SELECT id, nombre, sector, ibex35, gran_empresa, publica, participacion_publica, privacidad FROM empresas ORDER BY id',
  'SELECT empresa, fecha, titulo, url FROM fuentes ORDER BY empresa, fecha, orden',
  'SELECT id, nombre, descripcion FROM origenes ORDER BY id',
  'SELECT * FROM sanciones ORDER BY fecha DESC, empresa',
  'SELECT * FROM certificaciones ORDER BY empresa, fecha, norma',
  'SELECT empresa, fecha, dia, texto, url FROM cronologia ORDER BY empresa, fecha, dia, rowid',
  'SELECT original, ca FROM traducciones',
]

/** Aplica en memoria los archivos SQL de una carpeta, en orden. Quien la abre la cierra. */
export function aplicarMigraciones(carpeta, archivos = readdirSync(carpeta)) {
  const db = new DatabaseSync(':memory:')
  for (const archivo of archivos.filter((file) => file.endsWith('.sql')).sort())
    db.exec(readFileSync(carpeta + '/' + archivo, 'utf8'))
  return db
}

function leerMigraciones(carpeta) {
  const archivos = readdirSync(carpeta)
  const db = aplicarMigraciones(carpeta, archivos)
  try {
    const nombre = archivos
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .at(-1)
    return { filas: consultas.map((sql) => db.prepare(sql).all()), version: nombre }
  } finally {
    db.close()
  }
}

function leerD1() {
  const argumentos = [
    'd1',
    'query',
    config.baseDatos,
    '--sql=' + [sqlVersion, ...consultas, sqlVersion].join(';'),
  ]
  const salida = ejecutarCf(argumentos, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const respuestas = JSON.parse(salida)
  if (
    respuestas.length !== consultas.length + 2 ||
    !respuestas.every((r) => r.success && r.results.length)
  )
    throw new Error('D1 no ha devuelto el registro completo')
  const inicial = respuestas[0].results[0]
  if (!inicial.version || inicial.version !== respuestas.at(-1).results[0].version)
    throw new Error('D1 cambió mientras se leía el registro. Repite la compilación.')
  return {
    filas: respuestas.slice(1, -1).map((r) => r.results),
    version: inicial.version,
    migracion: inicial.name,
  }
}

let avisado = false

// Las migraciones no están en el repositorio: sin ellas, como en Workers Builds, se lee la D1 de producción.
// Sin ninguna de las dos, o con REGISTRO=muestra, se usa la selección de fichas de `muestra/`.
export function leerRegistro({ remoto = false } = {}) {
  const muestra = process.env.REGISTRO === 'muestra' || (!existsSync('migrations') && !conCuenta)
  const { filas, version, migracion } = remoto
    ? leerD1()
    : muestra
      ? leerMigraciones('muestra')
      : existsSync('migrations')
        ? leerMigraciones('migrations')
        : leerD1()
  const [brechas, empresas, fuentes, origenes, sanciones, certificaciones, cronologia, traducciones] =
    filas
  // Estas claves se usan también como rutas al escribir páginas, tarjetas y miniaturas en disco.
  for (const { id } of empresas)
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error('Identificador de empresa no válido')
  for (const { empresa, fecha } of brechas)
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(empresa) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha))
      throw new Error('Identificador de brecha no válido')

  if (muestra && !avisado) {
    avisado = true
    console.warn(`Registro de muestra: ${brechas.length} fichas de ${empresas.length} entidades`)
  }
  for (const b of brechas) {
    b.anadidaMs = Date.parse(b.anadida)
    if (!Number.isFinite(b.anadidaMs))
      throw new Error('Falta la fecha de alta de ' + b.empresa + '-' + b.fecha)
  }
  return {
    version,
    migracion,
    brechas,
    empresas,
    fuentes,
    origenes,
    sanciones,
    certificaciones,
    cronologia,
    traducciones: new Map(traducciones.map(({ original, ca }) => [original, ca])),
    historial: Map.groupBy(brechas, (b) => b.empresa),
  }
}
