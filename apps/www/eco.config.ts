import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
import { tailwindV4Preset } from '@ecopages/postcss-processor/presets/tailwind-v4';
import remarkGfm from 'remark-gfm';
import rehypePrettyCode from 'rehype-pretty-code';
import { rehypeSimpleTableWrapper } from './src/plugins/rehype-simple-table-wrapper';

const appRoot = import.meta.dirname;

export default defineConfig({
	integrations: [
		ecopagesJsxPlugin({
			extensions: ['.tsx'],
			mdx: {
				extensions: ['.mdx'],
				remarkPlugins: [remarkGfm],
				rehypePlugins: [
					[rehypePrettyCode, { theme: { light: 'light-plus', dark: 'dark-plus' } }],
					rehypeSimpleTableWrapper,
				],
			},
		}),
	],
	processors: [
		postcssProcessorPlugin(
			tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
			}),
		),
	],
	defaultMetadata: {
		title: 'Scripts Injector - Orchestrate your scripts declaratively',
		description:
			'Scripts Injector is a lightweight library that allows you to orchestrate your scripts declaratively with ease.',
	},
});
