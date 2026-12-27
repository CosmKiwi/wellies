import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
	version: string;
};

const envVersion =
	process.env.WELLIES_VERSION?.replace(/^v/, '') ||
	(process.env.GITHUB_REF_NAME?.startsWith('v') ? process.env.GITHUB_REF_NAME.slice(1) : '');
const appVersion = envVersion || pkg.version;

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	define: {
		__APP_VERSION__: JSON.stringify(appVersion)
	}
});
