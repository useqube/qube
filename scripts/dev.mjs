// Starts the API server and the Vite website together. Ctrl+C stops both.
import { spawn } from 'node:child_process';

const run = (cmd) => spawn(cmd, { stdio: 'inherit', shell: true });
const procs = [
  run('node --env-file-if-exists=.env --watch server/index.js'),
  run('npx vite'),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => code && stop()));
