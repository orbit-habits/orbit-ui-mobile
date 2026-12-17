import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { join, win32 } from 'node:path'

export type CompilerProbe = (command: string, args: string[]) => { stdout: string; status: number | null }

interface CompilerCandidate {
  command: string
  major: number
}

const probeProcess: CompilerProbe = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 })
  return { stdout: result.stdout, status: result.status }
}

export function parseClangMajor(versionOutput: string): number | undefined {
  const match = /clang version (\d+)\./.exec(versionOutput)
  return match ? Number(match[1]) : undefined
}

function readVisualStudioClang(probe: CompilerProbe, architecture: NodeJS.Architecture, programFilesX86: string): string[] {
  const vswhere = win32.join(programFilesX86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  const found = probe(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'])
  const installation = found.status === 0 ? found.stdout.trim().split(/\r?\n/)[0] : ''
  if (!installation) return []
  const hostFolder = architecture === 'arm64' ? 'ARM64' : 'x64'
  return [win32.join(installation, 'VC', 'Tools', 'Llvm', hostFolder, 'bin', 'clang++.exe')]
}

function listCompilerCandidates(probe: CompilerProbe, architecture: NodeJS.Architecture, programFilesX86: string): CompilerCandidate[] {
  const commands = ['clang++', ...readVisualStudioClang(probe, architecture, programFilesX86)]
  return commands.flatMap(command => {
    const version = probe(command, ['--version'])
    const major = version.status === 0 ? parseClangMajor(version.stdout) : undefined
    return major === undefined ? [] : [{ command, major }]
  })
}

/**
 * Windows runner images hold a standalone LLVM on PATH and a Clang inside Visual Studio. The newest candidate wins. The MSVC STL
 * owns its Clang minimum and reports it at compile time (STL1000), so no floor is copied here. Other platforms use the Clang on PATH.
 */
export function resolveCppCompiler(
  platform: NodeJS.Platform = process.platform,
  probe: CompilerProbe = probeProcess,
  architecture: NodeJS.Architecture = process.arch,
  programFilesX86: string = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
): string {
  if (platform !== 'win32') return 'clang++'
  const candidates = listCompilerCandidates(probe, architecture, programFilesX86)
  const newest = candidates.reduce<CompilerCandidate | undefined>((best, candidate) => (best && best.major >= candidate.major ? best : candidate), undefined)
  if (!newest) throw new Error('No Clang found on PATH or in Visual Studio.')
  return newest.command
}

const nativeProcessLimitMilliseconds = 600_000

/**
 * A native test passes this to `it`. `spawnSync` blocks the worker, so a Vitest timeout stops nothing and only fails a run
 * that already ended. `runNative` limits each process instead.
 */
export const noVitestTimeout = 0

export interface NativeRun {
  error: Error | undefined
  status: number | null
  output: string
}

/**
 * Runs a native tool with its output in a file under `directory`. A helper that the MSVC linker starts inherits the output
 * pipe and can keep it open for minutes after the compile ends. `spawnSync` waits for a pipe to close, so a pipe stalls the
 * test, and a file leaves nothing to wait for.
 *
 * A process that passes `limit` is stopped, and `error` names it. A compile of a few lines took minutes on a slow Windows
 * runner, so the default limit is there to stop a hang only.
 */
export function runNative(command: string, args: string[], directory: string, limit: number = nativeProcessLimitMilliseconds): NativeRun {
  const path = join(directory, `${randomUUID()}.log`)
  const descriptor = openSync(path, 'w')
  try {
    const result = spawnSync(command, args, { stdio: ['ignore', descriptor, descriptor], timeout: limit })
    return { error: result.error, status: result.status, output: readFileSync(path, 'utf8') }
  } finally {
    closeSync(descriptor)
  }
}
