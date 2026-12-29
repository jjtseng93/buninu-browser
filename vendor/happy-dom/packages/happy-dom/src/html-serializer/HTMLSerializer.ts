import type Element from '../nodes/element/Element.js';
import * as PropertySymbol from '../PropertySymbol.js';
import Node from '../nodes/node/Node.js';
import type DocumentType from '../nodes/document-type/DocumentType.js';
import type HTMLTemplateElement from '../nodes/html-template-element/HTMLTemplateElement.js';
import NodeTypeEnum from '../nodes/node/NodeTypeEnum.js';
import type ProcessingInstruction from '../nodes/processing-instruction/ProcessingInstruction.js';
import type DocumentFragment from '../nodes/document-fragment/DocumentFragment.js';
import type ShadowRoot from '../nodes/shadow-root/ShadowRoot.js';
import HTMLElementConfig from '../config/HTMLElementConfig.js';
import HTMLElementConfigContentModelEnum from '../config/HTMLElementConfigContentModelEnum.js';
import XMLEncodeUtility from '../utilities/XMLEncodeUtility.js';
import {shadowTemplateAttributes} from '../../../../../../lib/happy-dom/shadow-reference-target.js';

/**
 * Serializes a node into HTML.
 */
export default class HTMLSerializer {
	private options: {
		serializableShadowRoots: boolean;
		shadowRoots: ShadowRoot[] | null;
		allShadowRoots: boolean;
		excludeShadowRootTags: string[] | null;
	} = {
		serializableShadowRoots: false,
		shadowRoots: null,
		allShadowRoots: false,
		excludeShadowRootTags: null
	};

	/**
	 * Constructor.
	 *
	 * @param [options] Options.
	 * @param [options.serializableShadowRoots] If shadow roots should be serialized.
	 * @param [options.shadowRoots] Shadow roots to serialize.
	 * @param [options.allShadowRoots] If all shadow roots should be serialized.
	 * @param [options.excludeShadowRootTags] Tags to exclude from serialization.
	 */
	constructor(options?: {
		serializableShadowRoots?: boolean;
		shadowRoots?: ShadowRoot[] | null;
		allShadowRoots?: boolean;
		excludeShadowRootTags?: string[] | null;
	}) {
		if (options) {
			if (options.serializableShadowRoots) {
				this.options.serializableShadowRoots = options.serializableShadowRoots;
			}

			if (options.shadowRoots) {
				this.options.shadowRoots = options.shadowRoots;
			}

			if (options.allShadowRoots) {
				this.options.allShadowRoots = options.allShadowRoots;
			}

			if (options.excludeShadowRootTags) {
				this.options.excludeShadowRootTags = options.excludeShadowRootTags;
			}
		}
	}

	/** Serializes the contents of an element or document fragment. */
	public serializeContents(root: Element | DocumentFragment): string {
		let html = '';
		let children = root[PropertySymbol.nodeArray];
		if (root[PropertySymbol.nodeType] === NodeTypeEnum.elementNode) {
			const element = <Element>root;
			const shadow = element[PropertySymbol.shadowRoot];
			if (shadow && (this.options.allShadowRoots ||
				(this.options.serializableShadowRoots && shadow.serializable) ||
				this.options.shadowRoots?.includes(shadow)) &&
				!this.options.excludeShadowRootTags?.includes(element.tagName.toLowerCase())) {
				html += `<template shadowrootmode="${shadow.mode}"`;
				if (shadow.delegatesFocus) html += ' shadowrootdelegatesfocus=""';
				if (shadow.serializable) html += ' shadowrootserializable=""';
				if (shadow.clonable) html += ' shadowrootclonable=""';
				html += shadowTemplateAttributes(shadow, XMLEncodeUtility.encodeHTMLAttributeValue);
				html += '>' + this.serializeContents(shadow) + '</template>';
			}
			if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'template')
				children = (<HTMLTemplateElement>element).content[PropertySymbol.nodeArray];
		}
		for (const child of children) html += this.serializeToString(child);
		return html;
	}

	/**
	 * Renders an element as HTML.
	 *
	 * @param root Root element.
	 * @returns Result.
	 */
	public serializeToString(root: Node): string {
		switch (root[PropertySymbol.nodeType]) {
			case NodeTypeEnum.elementNode:
				const element = <Element>root;
				const prefix = element[PropertySymbol.prefix];
				const localName = element[PropertySymbol.localName]!;
				const config = HTMLElementConfig[<'a'>element[PropertySymbol.localName]];
				const tagName = prefix ? `${prefix}:${localName}` : localName;

				if (config?.contentModel === HTMLElementConfigContentModelEnum.noDescendants) {
					return `<${tagName}${this.getAttributes(element)}>`;
				}

				return `<${tagName}${this.getAttributes(element)}>${this.serializeContents(element)}</${tagName}>`;
			case Node.DOCUMENT_FRAGMENT_NODE:
			case Node.DOCUMENT_NODE:
				let html = '';
				for (const node of (<Node>root)[PropertySymbol.nodeArray]) {
					html += this.serializeToString(node);
				}
				return html;
			case NodeTypeEnum.commentNode:
				return `<!--${root.textContent}-->`;
			case NodeTypeEnum.processingInstructionNode:
				return `<!--?${(<ProcessingInstruction>root).target} ${root.textContent}?-->`;
			case NodeTypeEnum.textNode:
				const parentElement = root.parentElement;
				if (parentElement) {
					const parentConfig = HTMLElementConfig[<'a'>parentElement[PropertySymbol.localName]];
					if (parentConfig?.contentModel === HTMLElementConfigContentModelEnum.rawText) {
						return root.textContent;
					}
				}
				return XMLEncodeUtility.encodeTextContent(root.textContent);
			case NodeTypeEnum.documentTypeNode:
				const doctype = <DocumentType>root;
				const identifier = doctype.publicId ? ' PUBLIC' : doctype.systemId ? ' SYSTEM' : '';
				const publicId = doctype.publicId ? ` "${doctype.publicId}"` : '';
				const systemId = doctype.systemId ? ` "${doctype.systemId}"` : '';
				return `<!DOCTYPE ${doctype.name}${identifier}${publicId}${systemId}>`;
		}

		return '';
	}

	/**
	 * Returns attributes as a string.
	 *
	 * @param element Element.
	 * @returns Attributes.
	 */
	private getAttributes(element: Element): string {
		let attributeString = '';

		const attributes = (<Element>element)[PropertySymbol.attributes][PropertySymbol.items];

		if (element[PropertySymbol.isValue] && !element.hasAttributeNS(null, 'is')) {
			attributeString +=
				' is="' + XMLEncodeUtility.encodeHTMLAttributeValue(element[PropertySymbol.isValue]) + '"';
		}

		for (const attribute of attributes.values()) {
			const escapedValue = XMLEncodeUtility.encodeHTMLAttributeValue(
				attribute[PropertySymbol.value]
			);
			attributeString += ' ' + attribute[PropertySymbol.name] + '="' + escapedValue + '"';
		}

		return attributeString;
	}
}
