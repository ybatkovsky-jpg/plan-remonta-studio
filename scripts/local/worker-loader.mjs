// Модуль воркера для локальной площадки: горячая перезагрузка без пересоздания модуля на каждом
// запросе. Используется в `npm run dev` и `npm test`.
import { statSync } from 'node:fs'

// Каждый новый `import()` с иной строкой запроса остаётся в памяти до конца процесса: собранный
// воркер (около 5 МБ), импортированный на каждый запрос, за ночь опросов исчерпал память площадки.
// Модуль пересоздаётся, только когда изменился один из его исходников.
export function workerLoader(files, url) {
  let worker = null
  let stamp = -1
  const latest = () =>
    files.reduce((time, file) => {
      try {
        return Math.max(time, statSync(file).mtimeMs)
      } catch {
        return time
      }
    }, 0)
  return async () => {
    const current = latest()
    if (!worker || current !== stamp) {
      worker = await import(url + '?t=' + current)
      stamp = current
    }
    return worker.default
  }
}
