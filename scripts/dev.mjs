// Development: one Node process serves the API and the Next.js app (hot reload) on one port.
// It restarts when server code or code shared with the server changes. Ctrl+C stops it.
import { spawn } from 'node:child_process';

const watch = ['server', 'src/store/actions.js', 'src/lib', 'src/data'].map((p) => `--watch-path=${p}`);
const child = spawn(process.execPath, [...watch, 'server/index.js'], {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'development', PORT: process.env.PORT || '3000' },
});
const stop = () => { child.kill('SIGTERM'); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
