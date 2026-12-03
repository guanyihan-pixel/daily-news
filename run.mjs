/**
 * Runs the build with up to three attempts.
 *
 * Node's fetch layer can abort the whole process with an internal assertion on
 * rare network races; that happens below this program, so a try/catch inside
 * the build cannot see it. A short-lived wrapper can: each attempt is a fresh
 * process, so a crash costs one retry instead of the day's page.
 *
 * @module dsh-daily-news-cloud/run
 */

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ATTEMPTS = 3

/** @param {number} attempt @returns {Promise<number>} the child's exit code. */
function runOnce(attempt) {
  return new Promise(resolve => {
    console.log(`[run] attempt ${attempt}`)
    const child = spawn(process.execPath, [join(HERE, 'build.mjs')], { stdio: 'inherit', windowsHide: true })
    child.on('error', error => {
      console.error('[run] could not start the build:', error.message)
      resolve(1)
    })
    child.on('exit', code => resolve(code ?? 1))
  })
}

for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  const code = await runOnce(attempt)
  if (code === 0) process.exit(0)
  if (code === 2) {
    console.error('[run] the build refused to publish (no candidates); not retrying')
    process.exit(2)
  }
  console.error(`[run] attempt ${attempt} failed with exit ${code}`)
  if (attempt < ATTEMPTS) await new Promise(resolve => setTimeout(resolve, 5000))
}

console.error('[run] all attempts failed')
process.exit(1)
