import { eco } from '@ecopages/core';
import { Footer } from '@/components/footer';
import { BaseLayout, type BaseLayoutProps } from '@/layouts/base-layout/base-layout';
import type { JsxRenderable } from '@ecopages/jsx';

export const ProseLayout = eco.component<BaseLayoutProps, JsxRenderable>({
	dependencies: {
		components: [BaseLayout, Footer],
	},
	render: ({ children, class: className }) => {
		return (
			<BaseLayout class={className}>
				<div class="prose">{children}</div>
			</BaseLayout>
		);
	},
});
