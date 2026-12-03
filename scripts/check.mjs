// Syntax-checks every source file without running it. Used by `npm run check` and CI.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const root = process.cwd()
const source = ['dist', 'worker', 'scripts', 'tests'].filter((dir) => existsSync(join(root, dir)))

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

// `dist/server` is build output, dot folders belong to the hosting platform.
const skip = (path) =>
  path.split(sep).some((part) => part.startsWith('.') || part === 'server' || part === 'node_modules')
const files = source
  .flatMap((dir) => walk(join(root, dir)))
  .filter((path) => /\.(js|mjs)$/.test(path) && !skip(relative(root, path)))

const broken = files.flatMap((file) => {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  return result.status === 0 ? [] : [result.stderr.trim()]
})

for (const error of broken) console.error(error)
console.log(broken.length ? `${broken.length} of ${files.length} files failed` : `${files.length} files checked`)
process.exit(broken.length ? 1 : 0)
