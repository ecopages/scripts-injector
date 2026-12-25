import type { ScriptsInjector } from './scripts-injector.js';
import type { conditions } from './triggers.js';

export type OnDataLoadedEvent = CustomEvent<{
	/** Script URLs that loaded or were already in the page */
	loadedScripts: string[];
	/** Script URLs that failed to load */
	failedScripts: string[];
}>;

export type Conditions = (typeof conditions)[number];

export type TriggerSpecificConfig = {
	value?: string | boolean;
	scripts: string[];
};

export type InjectorMapConfig = Record<string, TriggerSpecificConfig>;

export type GlobalInjectorMapConfig = Record<string, InjectorMapConfig>;

/** The object returned by `initGlobalInjector()`. */
export interface GlobalInjectorHandle {
	/**
	 * Reads the trigger maps again and binds elements that are not bound yet. Call it after a
	 * client-side navigation. Elements already bound keep the rules they were bound with.
	 */
	refresh: () => void;
	/** Removes every listener and observer. `refresh()` does nothing afterwards. */
	cleanup: () => void;
}

declare global {
	interface HTMLElementTagNameMap {
		'scripts-injector': ScriptsInjector;
	}
	namespace JSX {
		interface IntrinsicElements {
			/** `scripts` is optional here because an injector map can replace it. */
			'scripts-injector': Partial<ScriptInjectorProps> & Record<string, unknown>;
		}
	}
	interface DocumentEventMap {
		'data-loaded': OnDataLoadedEvent;
	}
	interface HTMLElementEventMap {
		'data-loaded': OnDataLoadedEvent;
	}
}

export type InteractionEvent =
	| 'click'
	| 'dblclick'
	| 'mousedown'
	| 'mouseup'
	| 'mouseenter'
	| 'mouseleave'
	| 'mousemove'
	| 'mouseover'
	| 'mouseout'
	| 'touchstart'
	| 'touchend'
	| 'touchmove'
	| 'touchcancel'
	| 'keydown'
	| 'keypress'
	| 'keyup'
	| 'focus'
	| 'blur'
	| 'focusin'
	| 'focusout'
	| 'input'
	| 'change'
	| 'submit'
	| 'scroll'
	| 'resize';

export type InteractionEventsString =
	| InteractionEvent
	| `${InteractionEvent},${InteractionEvent}`
	| `${InteractionEvent},${InteractionEvent},${InteractionEvent}`
	| (string & {});

export type ScriptInjectorProps = {
	/**
	 * Load the scripts when the browser is idle, after two seconds at most
	 * @example <scripts-injector on:idle></scripts-injector>
	 */
	'on:idle'?: boolean;
	/**
	 * Load the script based on a series of events.
	 * Accepts a comma-separated list of event names.
	 * @example <scripts-injector on:interaction="mouseenter,focusin"></scripts-injector>
	 */
	'on:interaction'?: InteractionEventsString;
	/**
	 * Import a script to be loaded when the observer detects the element is in the viewport
	 * @example <scripts-injector on:visible="50px 1px"></scripts-injector>
	 */
	'on:visible'?: string | boolean;
	/**
	 * A list of scripts to be loaded, comma separated.
	 */
	scripts: string;
};
