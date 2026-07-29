import { isAbsolute, normalize } from 'node:path';

const FORBIDDEN_SYNTAX = /[;&|><`$\r\n]/;
const ESCAPE_OPTIONS = new Set(['-C', '--git-dir', '--work-tree']);
const EMBEDDED_PATH_OPTIONS = ['--output=', '--contents=', '--config-env=', '--exec-path='];

export function parseCourseCommand(input: string, allowedSubcommands: string[]): string[] {
  if (FORBIDDEN_SYNTAX.test(input)) throw new Error('Shell syntax is not allowed');
  const argv = input.trim().match(/"[^"]*"|'[^']*'|\S+/g)?.map((part) => part.replace(/^(['"])(.*)\1$/, '$2')) ?? [];
  if (argv[0] !== 'git' || !argv[1]) throw new Error('Only Git commands are allowed');
  if (!allowedSubcommands.includes(argv[1])) throw new Error(`Git subcommand is not allowed: ${argv[1]}`);
  if (argv.some((arg) => ESCAPE_OPTIONS.has(arg) || arg.startsWith('--git-dir=') || arg.startsWith('--work-tree='))) {
    throw new Error('Repository escape options are not allowed');
  }
  if (argv.some((arg) => EMBEDDED_PATH_OPTIONS.some((prefix) => arg.startsWith(prefix)))) {
    throw new Error('Options containing external paths are not allowed');
  }
  for (const arg of argv.slice(2)) {
    if (isAbsolute(arg) || normalize(arg).startsWith('..')) throw new Error('Paths must stay inside the practice repository');
  }
  const args = argv.slice(2);
  if (argv[1] === 'branch' && !(
    args.length === 0
    || (args.length === 1 && (args[0] === '-vv' || !args[0]!.startsWith('-')))
    || (args.length === 2 && args.every((arg) => !arg.startsWith('-')))
  )) throw new Error('This branch form is not allowed');
  if (argv[1] === 'switch' && !(
    (args.length === 1 && !args[0]!.startsWith('-'))
    || (args.length === 2 && ['-c', '--create'].includes(args[0]!) && !args[1]!.startsWith('-'))
    || (args.length === 4 && args[0] === '--no-track'
      && ['-c', '--create'].includes(args[1]!)
      && !args[2]!.startsWith('-') && !args[3]!.startsWith('-'))
  )) throw new Error('This switch form is not allowed');
  return argv;
}
