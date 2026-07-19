import { isAbsolute, normalize } from 'node:path';

const FORBIDDEN_SYNTAX = /[;&|><`$\r\n]/;
const ESCAPE_OPTIONS = new Set(['-C', '--git-dir', '--work-tree']);

export function parseCourseCommand(input: string, allowedSubcommands: string[]): string[] {
  if (FORBIDDEN_SYNTAX.test(input)) throw new Error('Shell syntax is not allowed');
  const argv = input.trim().match(/"[^"]*"|'[^']*'|\S+/g)?.map((part) => part.replace(/^(['"])(.*)\1$/, '$2')) ?? [];
  if (argv[0] !== 'git' || !argv[1]) throw new Error('Only Git commands are allowed');
  if (!allowedSubcommands.includes(argv[1])) throw new Error(`Git subcommand is not allowed: ${argv[1]}`);
  if (argv.some((arg) => ESCAPE_OPTIONS.has(arg) || arg.startsWith('--git-dir=') || arg.startsWith('--work-tree='))) {
    throw new Error('Repository escape options are not allowed');
  }
  for (const arg of argv.slice(2)) {
    if (isAbsolute(arg) || normalize(arg).startsWith('..')) throw new Error('Paths must stay inside the practice repository');
  }
  return argv;
}
