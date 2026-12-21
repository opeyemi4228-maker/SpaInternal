/** Builds the app's own server into .next-desktop/standalone. Then electron-builder packages it (npm run desktop:mac / desktop:win). */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '.next-desktop');
rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'build'], { cwd: root, stdio: 'inherit', env: { ...process.env, ESB_DESKTOP_BUILD: '1' } });
const app = join(out, 'standalone');
cpSync(join(out, 'static'), join(app, '.next-desktop', 'static'), { recursive: true });
cpSync(join(root, 'public'), join(app, 'public'), { recursive: true });
// Never ship this computer's data or settings.
for (const f of readdirSync(app)) if (f === 'data' || f === 'dist' || f.startsWith('.env')) rmSync(join(app, f), { recursive: true, force: true });
if (!existsSync(join(app, 'server.js'))) throw new Error('The build has no server.js');
console.log('Ready to package:', app);
