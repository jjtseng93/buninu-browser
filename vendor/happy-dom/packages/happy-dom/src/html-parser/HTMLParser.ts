import {registryForNode, registryForDocument, creationOptionsForRegistry, hasRegistryAssignment} from '../../../../../../lib/happy-dom/custom-element-registry-state.js';
import {duplicateScriptAttributes} from '../../../../../../lib/happy-dom/script-start-tags.js';
import type Document from '../nodes/document/Document.js';
import * as PropertySymbol from '../PropertySymbol.js';
import NamespaceURI from '../config/NamespaceURI.js';
import type HTMLScriptElement from '../nodes/html-script-element/HTMLScriptElement.js';
import type Element from '../nodes/element/Element.js';
import type HTMLLinkElement from '../nodes/html-link-element/HTMLLinkElement.js';
import type Node from '../nodes/node/Node.js';
import type DocumentFragment from '../nodes/document-fragment/DocumentFragment.js';
import HTMLElementConfig from '../config/HTMLElementConfig.js';
import HTMLElementConfigContentModelEnum from '../config/HTMLElementConfigContentModelEnum.js';
import SVGElementConfig from '../config/SVGElementConfig.js';
import StringUtility from '../utilities/StringUtility.js';
import type BrowserWindow from '../window/BrowserWindow.js';
import type DocumentType from '../nodes/document-type/DocumentType.js';
import type HTMLHeadElement from '../nodes/html-head-element/HTMLHeadElement.js';
import type HTMLBodyElement from '../nodes/html-body-element/HTMLBodyElement.js';
import type HTMLHtmlElement from '../nodes/html-html-element/HTMLHtmlElement.js';
import XMLEncodeUtility from '../utilities/XMLEncodeUtility.js';
import NodeTypeEnum from '../nodes/node/NodeTypeEnum.js';
import NodeFactory from '../nodes/NodeFactory.js';
import type Text from '../nodes/text/Text.js';

/**
 * Markup RegExp.
 *
 * Group 1: A start tag can only begin with an ASCII letter. Otherwise a
 * literal "<" stays in the text and the next character is reconsumed.
 * Group 2: End tag (e.g. "div" in "</div>").
 * Group 3: Comment start tag "<!--"
 * Group 4: Comment end tag "-->"
 * Group 5: Document type start tag "<!"
 * Group 6: Processing instruction start tag "<?"
 * Group 7: End of self closing start tag (e.g. "/>" in "<img/>").
 * Group 8: End of start tag or comment tag (e.g. ">" in "<div>").
 */
const MARKUP_REGEXP = /<([A-Za-z][^\s/!>?]*)|<\/([^\s/!>?]+)\s*>|(<!--)|(-->|--!>)|(<!)|(<\?)|(\/>)|(>)/gm;

// Tokens reprocessed in the HTML insertion mode at a foreign boundary.
const HTML_BREAKOUT = new Set(('b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 ' +
	'head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var').split(' '));

function integrationPoint(node: Element): boolean {
	const name = node[PropertySymbol.localName];
	if (node[PropertySymbol.namespaceURI] === NamespaceURI.svg)
		return name === 'foreignObject' || name === 'desc' || name === 'title';
	return node[PropertySymbol.namespaceURI] === NamespaceURI.mathML &&
		(['mi', 'mo', 'mn', 'ms', 'mtext'].includes(name) ||
			name === 'annotation-xml' && /^(?:text\/html|application\/xhtml\+xml)$/i.test(node.getAttribute('encoding') ?? ''));
}

/**
 * Attribute RegExp.
 *
 * Group 1: Attribute name when the attribute has a value with no apostrophes (e.g. "name" in "<div name=value>").
 * Group 2: Attribute value when the attribute has a value with no apostrophes (e.g. "value" in "<div name="value">").
 * Group 3: Attribute name when the attribute has a value using double apostrophe (e.g. "name" in "<div name="value">").
 * Group 4: Attribute value when the attribute has a value using double apostrophe (e.g. "value" in "<div name="value">").
 * Group 5: Attribute end apostrophe when the attribute has a value using double apostrophe (e.g. '"' in "<div name="value">").
 * Group 6: Attribute name when the attribute has a value using single apostrophe (e.g. "name" in "<div name='value'>").
 * Group 7: Attribute value when the attribute has a value using single apostrophe (e.g. "value" in "<div name='value'>").
 * Group 8: Attribute end apostrophe when the attribute has a value using single apostrophe (e.g. "'" in "<div name='value'>").
 * Group 9: Attribute name when the attribute has no value (e.g. "disabled" in "<div disabled>").
 */
// HTML names are delimited by ASCII whitespace, '/', '>' or '='. Unicode
// letters and non-ASCII whitespace remain part of the name (and unquoted value).
// A leading quote starts a quoted value. Inside an unquoted value, even
// parse-error characters such as '=' are appended until whitespace or '>'.
const ATTRIBUTE_REGEXP =
	/[\t\n\f\r ]*([^\t\n\f\r />=]+)[\t\n\f\r ]*=[\t\n\f\r ]*((?!["'])[^\t\n\f\r >]+)|[\t\n\f\r ]*([^\t\n\f\r />=]+)[\t\n\f\r ]*=[\t\n\f\r ]*"([^"]*)("{0,1})|[\t\n\f\r ]*([^\t\n\f\r />=]+)[\t\n\f\r ]*=[\t\n\f\r ]*'([^']*)('{0,1})|[\t\n\f\r ]*([^\t\n\f\r />=]+)/gm;

/**
 * Document type attribute RegExp.
 *
 * Group 1: Attribute value.
 */
const DOCUMENT_TYPE_ATTRIBUTE_REGEXP = /"([^"]+)"/gm;

/**
 * Space RegExp.
 */
const SPACE_REGEXP = /\s+/;

/**
 * Space in the beginning of string RegExp.
 */
const SPACE_IN_BEGINNING_REGEXP = /^\s+/;

// A parser-blocking script can leave an incomplete token at its insertion
// point. Keep only its immediately following character run, in source form.
export const scriptContinuations = new WeakMap<Element, string>();

/**
 * Markup read state (which state the parser is in).
 */
enum MarkupReadStateEnum {
	any = 'any',
	startTag = 'startTag',
	comment = 'comment',
	documentType = 'documentType',
	processingInstruction = 'processingInstruction',
	rawTextElement = 'rawTextElement'
}

/**
 * Document type.
 */
interface IDocumentType {
	name: string;
	publicId: string;
	systemId: string;
}

/**
 * How much of the HTML document that has been parsed (where the parser level is).
 */
enum HTMLDocumentStructureLevelEnum {
	root = 0,
	doctype = 1,
	documentElement = 2,
	head = 3,
	body = 4,
	afterBody = 5
}

interface IHTMLDocumentStructure {
	nodes: {
		doctype: DocumentType | null;
		documentElement: HTMLHtmlElement;
		head: HTMLHeadElement;
		body: HTMLBodyElement;
	};
	level: HTMLDocumentStructureLevelEnum;
}

/**
 * HTML parser.
 */
export default class HTMLParser {
	private window: BrowserWindow;
	private evaluateScripts: boolean = false;
	private isTemplateDocumentFragment: boolean = false;
	private rootNode: Element | DocumentFragment | Document | null = null;
	private rootDocument: Document | null = null;
	private nodeStack: Node[] = [];
	private tagNameStack: Array<string | null> = [];
	private documentStructure: IHTMLDocumentStructure | null = null;
	private startTagIndex = 0;
	private markupRegExp: RegExp | null = null;
	private nextElement: Element | null = null;
	// Unlike open elements, this pointer survives a form popped inside a table.
	private formElement: Element | null = null;
	private currentNode: Node | null = null;
	private readState: MarkupReadStateEnum = MarkupReadStateEnum.any;
	private plaintext = false;
	private plaintextTrailingCR = false;
	private ignoreLeadingLF = false;

	/**
	 * Constructor.
	 *
	 * @param window Window.
	 * @param [options] Options.
	 * @param [options.evaluateScripts] Set to "true" to enable script execution
	 * @param [options.isTemplateDocumentFragment] Set to "true" if parsing a template content fragment.
	 */
	constructor(
		window: BrowserWindow,
		options?: {
			evaluateScripts?: boolean;
			isTemplateDocumentFragment?: boolean;
		}
	) {
		this.window = window;

		if (options?.evaluateScripts) {
			this.evaluateScripts = true;
		}

		if (options?.isTemplateDocumentFragment) {
			this.isTemplateDocumentFragment = true;
		}
	}
	/**
	 * Parses HTML a root element containing nodes found.
	 *
	 * @param html HTML string.
	 * @param [rootNode] Root node.
	 * @returns Root node.
	 */
	public parse(
		html: string,
		rootNode?: Element | DocumentFragment | Document
	): Element | DocumentFragment | Document {
		this.rootNode = rootNode || this.window.document.createDocumentFragment();
		this.rootDocument =
			this.rootNode[PropertySymbol.nodeType] === NodeTypeEnum.documentNode
				? <Document>this.rootNode
				: this.window.document;
		this.nodeStack = [this.rootNode];
		this.tagNameStack = [null];
		this.currentNode = this.rootNode;
		this.formElement = null;
		if (!this.isTemplateDocumentFragment) {
			for (let node: Node | null = this.rootNode; node; node = node.parentNode) {
				if ((<Element>node)[PropertySymbol.namespaceURI] === NamespaceURI.html &&
					(<Element>node)[PropertySymbol.localName] === 'form') {
					this.formElement = <Element>node;
					break;
				}
			}
		}
		this.readState = <MarkupReadStateEnum>MarkupReadStateEnum.any;
		this.plaintext = (<Element>this.rootNode)[PropertySymbol.namespaceURI] === NamespaceURI.html
			&& (<Element>this.rootNode)[PropertySymbol.localName] === 'plaintext';
		this.plaintextTrailingCR = false;
		this.ignoreLeadingLF = false;
		this.documentStructure = null;
		this.startTagIndex = 0;
		this.markupRegExp = new RegExp(MARKUP_REGEXP);

		if (this.rootNode[PropertySymbol.nodeType] === NodeTypeEnum.documentNode) {
			const { doctype, documentElement, head, body } = <Document>this.rootNode;

			if (!documentElement || !head || !body) {
				throw new Error(
					'Failed to parse HTML: The root node must have "documentElement", "head" and "body".\n\nWe should not end up here and it is therefore a bug in Happy DOM. Please report this issue.'
				);
			}

			this.documentStructure = {
				nodes: {
					doctype: doctype || null,
					documentElement,
					head,
					body
				},
				level: HTMLDocumentStructureLevelEnum.root
			};
		}

		if (this.rootNode instanceof this.window.HTMLHtmlElement) {
			const head = this.rootDocument!.createElement('head');
			const body = this.rootDocument!.createElement('body');
			while (this.rootNode[PropertySymbol.nodeArray].length > 0) {
				this.rootNode[PropertySymbol.removeChild](
					this.rootNode[PropertySymbol.nodeArray][
						this.rootNode[PropertySymbol.nodeArray].length - 1
					]
				);
			}

			this.rootNode[PropertySymbol.appendChild](head);
			this.rootNode[PropertySymbol.appendChild](body);

			this.documentStructure = {
				nodes: {
					doctype: null,
					documentElement: this.rootNode,
					head,
					body
				},
				level: HTMLDocumentStructureLevelEnum.documentElement
			};
		}

		this.appendMarkup(html);
		return this.rootNode;
	}

	/** Whether incoming document writes are literal text rather than markup. */
	public get isPlaintext(): boolean {
		return this.plaintext;
	}

	/** PLAINTEXT has no tags or character references; only input preprocessing. */
	private appendPlaintext(text: string): void {
		if (!text) return;
		// CRLF is one newline even when two document.write calls split the pair.
		const trailingCR = text.endsWith('\r');
		if (this.plaintextTrailingCR && text.startsWith('\n')) text = text.slice(1);
		this.plaintextTrailingCR = trailingCR;
		text = text.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD');
		if (!text) return;
		const last = this.currentNode!.lastChild;
		if (last?.[PropertySymbol.nodeType] === NodeTypeEnum.textNode) {
			(<Text>last).appendData(text);
		} else {
			this.currentNode![PropertySymbol.appendChild](this.rootDocument!.createTextNode(text), true);
		}
	}

	/** Continue a document write with the same open elements and document structure.
	 * The caller retains incomplete markup tokens until the next write. */
	public appendMarkup(html: string): void {
		if (this.plaintext) { this.appendPlaintext(String(html)); return; }
		const markupRegExp = this.markupRegExp!;
		markupRegExp.lastIndex = 0;
		let match: RegExpExecArray | null;
		let lastIndex = 0;

		html = String(html);

		while ((match = markupRegExp.exec(html))) {
			switch (this.readState) {
				case MarkupReadStateEnum.any:
					// Plain text between tags.
					if (
						match.index !== lastIndex &&
						(match[1] || match[2] || match[3] || match[5] !== undefined || match[6])
					) {
						this.parsePlainText(html.substring(lastIndex, match.index));
					}
					// Any intervening token, including a comment, ends the exception.
					this.ignoreLeadingLF = false;

					if (match[1]) {
						// Start tag.
						this.nextElement = this.getStartTagElement(match[1]);

						this.startTagIndex = markupRegExp.lastIndex;
						this.readState = MarkupReadStateEnum.startTag;
					} else if (match[2]) {
						// End tag.
						this.parseEndTag(match[2]);
					} else if (match[3]) {
						// Comment.
						this.startTagIndex = markupRegExp.lastIndex;
						this.readState = MarkupReadStateEnum.comment;
					} else if (match[5] !== undefined) {
						// CDATA depends on the adjusted current node, even for a
						// foreign integration point used as a fragment context.
						const ns = (<Element>this.currentNode)[PropertySymbol.namespaceURI];
						if ((ns === NamespaceURI.svg || ns === NamespaceURI.mathML) && html.startsWith('[CDATA[', markupRegExp.lastIndex)) {
							const start = markupRegExp.lastIndex + 7;
							const end = html.indexOf(']]>', start);
							const text = html.slice(start, end < 0 ? html.length : end).replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD');
							this.appendForeignText(text);
							markupRegExp.lastIndex = end < 0 ? html.length : end + 3;
							break;
						}
						// Document type.
						this.startTagIndex = markupRegExp.lastIndex;
						this.readState = MarkupReadStateEnum.documentType;
					} else if (match[6]) {
						// Processing instruction.
						this.startTagIndex = markupRegExp.lastIndex;
						this.readState = MarkupReadStateEnum.processingInstruction;
					} else {
						// Plain text between tags, including the matched tag as it is not a valid start or end tag.
						this.parsePlainText(html.substring(lastIndex, markupRegExp.lastIndex));
					}

					break;
				case MarkupReadStateEnum.startTag:
					// End of start tag

					// match[2] is matching an end tag in case the start tag wasn't closed (e.g. "<div\n</ul>" instead of "<div>\n</ul>").
					// match[7] is matching "/>" (e.g. "<img/>").
					// match[8] is matching ">" (e.g. "<div>").
					if (match[7] || match[8] || match[2]) {
						if (this.nextElement) {
							const attributeString = html.substring(
								this.startTagIndex,
								match[2] ? markupRegExp.lastIndex - 1 : match.index + (match[7] ? 1 : 0)
							);
							const isSelfClosed = !!match[7];

							this.parseEndOfStartTag(attributeString, isSelfClosed);
							if ((<Element>this.currentNode)?.[PropertySymbol.localName] === 'plaintext' && (<Element>this.currentNode)?.[PropertySymbol.namespaceURI] === NamespaceURI.html) {
								this.plaintext = true;
								this.appendPlaintext(html.slice(markupRegExp.lastIndex));
								return;
							}
						} else {
							// If "nextElement" is set to null, the tag is not allowed (<html>, <head> and <body> are not allowed in an HTML fragment or to be nested).
							this.readState = MarkupReadStateEnum.any;
						}
					}
					break;
				case MarkupReadStateEnum.comment:
					// Comment end tag.

					if (match[4]) {
						this.parseComment(html.substring(this.startTagIndex, match.index));
					} else if (match[3]) {
						// The "--" can be part of the end tag (e.g. "<!-->").
						markupRegExp.lastIndex -= 2;
					}
					break;
				case MarkupReadStateEnum.documentType:
					// Document type end tag.

					if (match[7] || match[8]) {
						this.parseDocumentType(html.substring(this.startTagIndex, match.index));
					}
					break;
				case MarkupReadStateEnum.processingInstruction:
					// Processing instruction end tag.

					if (match[7] || match[8]) {
						// Processing instructions are not supported in HTML and are rendered as comments.
						this.parseComment('?' + html.substring(this.startTagIndex, match.index));
					}
					break;
				case MarkupReadStateEnum.rawTextElement:
					// End tag of raw text content.

					// <script> and <style> elements are raw text elements.

					if (match[2]) {
						this.parseRawTextElementContent(
							match[2],
							html.substring(this.startTagIndex, match.index)
						);
					}
					break;
			}

			if (this.currentNode && (this.readState === MarkupReadStateEnum.rawTextElement ||
				(this.readState === MarkupReadStateEnum.any &&
				(<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.html &&
				HTMLElementConfig[(<Element>this.currentNode)[PropertySymbol.localName]]?.contentModel === HTMLElementConfigContentModelEnum.rcdata))) {
				const tag = (<Element>this.currentNode)[PropertySymbol.localName];
				const end = new RegExp('</' + tag + '(?=[\\t\\n\\f\\r />])[^>]*>', 'gi');
				end.lastIndex = markupRegExp.lastIndex;
				const closing = end.exec(html);
				const text = html.slice(markupRegExp.lastIndex, closing?.index ?? html.length);
				if (closing && tag === 'script' && this.documentStructure && end.lastIndex < html.length && html[end.lastIndex] !== '<') {
					const next = html.indexOf('<', end.lastIndex);
					const following = html.slice(end.lastIndex, next < 0 ? html.length : next);
					if (/[^\t\n\f\r ]/.test(following)) scriptContinuations.set(<Element>this.currentNode, following);
				}
				this.parseRawTextElementContent(tag, text);
				markupRegExp.lastIndex = closing ? end.lastIndex : html.length;
			}

			lastIndex = markupRegExp.lastIndex;
		}

		// Plain text after tags.

		if (lastIndex !== html.length && this.currentNode) {
			this.parsePlainText(html.substring(lastIndex));
		}

	}

	/**
	 * Parses plain text.
	 *
	 * @param text Text.
	 */
	private parsePlainText(text: string): void {
		const ns = (<Element>this.currentNode)[PropertySymbol.namespaceURI];
		if (ns === NamespaceURI.svg || ns === NamespaceURI.mathML) {
			this.appendForeignText(XMLEncodeUtility.decodeHTMLEntities(text.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD')));
			return;
		}
		if (this.ignoreLeadingLF) {
			this.ignoreLeadingLF = false;
			// HTML "in body": discard just the first LF token. A character
			// reference can produce it too. Do not decode the remainder twice.
			const decoded = XMLEncodeUtility.decodeHTMLEntities(text.replace(/\r\n?/g, '\n'));
			const value = decoded.startsWith('\n') ? decoded.slice(1) : decoded;
			if (value) this.currentNode![PropertySymbol.appendChild](this.rootDocument!.createTextNode(value), true);
			return;
		}
		if (this.documentStructure) {
			const level = this.documentStructure.level;
			const { documentElement, head, body } = this.documentStructure.nodes;

			// We should remove space in beginning inside the document and the <html> tag.
			const htmlText =
				(this.currentNode === this.rootNode || this.currentNode === documentElement) &&
				level < HTMLDocumentStructureLevelEnum.head &&
				body[PropertySymbol.elementArray].length === 0
					? text.replace(SPACE_IN_BEGINNING_REGEXP, '')
					: text;

			if (htmlText) {
				const textNode = this.rootDocument!.createTextNode(
					XMLEncodeUtility.decodeHTMLEntities(htmlText)
				);
				if (this.currentNode === head && /[^\t\n\f\r ]/.test(textNode.data)) {
					const start = textNode.data.search(/[^\t\n\f\r ]/);
					if (start) head[PropertySymbol.appendChild](this.rootDocument!.createTextNode(textNode.data.slice(0, start)), true);
					textNode[PropertySymbol.data] = textNode.data.slice(start);
					this.leaveHead();
					body[PropertySymbol.appendChild](textNode, true);
				} else if (
					this.currentNode === this.rootNode ||
					this.currentNode === documentElement ||
					(this.currentNode === head && level >= HTMLDocumentStructureLevelEnum.body)
				) {
					if (level === HTMLDocumentStructureLevelEnum.head) {
						// Space between <head> and <body> is allowed
						documentElement[PropertySymbol.insertBefore](textNode, body, true);
					} else if (body.lastChild?.[PropertySymbol.nodeType] === NodeTypeEnum.textNode) {
						// If the last child of the body is a text node, we should append the text to it.
						(<Text>body.lastChild)[PropertySymbol.data] += text;
					} else {
						// Nodes outside <html>, <head> and <body> should be appended to the body
						body[PropertySymbol.appendChild](textNode, true);
					}
				} else {
					this.currentNode![PropertySymbol.appendChild](textNode, true);
				}
			}
		} else {
			const textNode = this.rootDocument!.createTextNode(XMLEncodeUtility.decodeHTMLEntities(text));
			this.currentNode![PropertySymbol.appendChild](textNode, true);
		}
	}

	private appendForeignText(text: string): void {
		if (!text) return;
		const last = this.currentNode!.lastChild;
		if (last?.nodeType === NodeTypeEnum.textNode) last.nodeValue += text;
		else this.currentNode![PropertySymbol.appendChild](this.rootDocument!.createTextNode(text), true);
	}

	/**
	 * Parses end of start tag.
	 *
	 * @param attributeString Attribute string.
	 * @param isSelfClosed Is self closed.
	 */
	private parseEndOfStartTag(attributeString: string, isSelfClosed: boolean): void {
		if (
			attributeString &&
			(!this.documentStructure ||
				this.nextElement !== this.documentStructure.nodes.head ||
				this.documentStructure.level < HTMLDocumentStructureLevelEnum.body)
		) {
			const attributeRegexp = new RegExp(ATTRIBUTE_REGEXP);
			let attributeMatch: RegExpExecArray | null;

			while ((attributeMatch = attributeRegexp.exec(attributeString))) {
				if (
					(attributeMatch[1] && attributeMatch[2]) ||
					(attributeMatch[3] && attributeMatch[5] === '"') ||
					(attributeMatch[6] && attributeMatch[8] === "'") ||
					attributeMatch[9]
				) {
					// Valid attribute name and value.
					// A slash immediately before '>' still belongs to an unquoted
					// value. Only a slash outside that value self-closes foreign tags.
					if (isSelfClosed && attributeMatch[1] && attributeRegexp.lastIndex === attributeString.length) {
						isSelfClosed = false;
					}
					let name =
						(attributeMatch[1] || attributeMatch[3] || attributeMatch[6] || attributeMatch[9] || '').replace(/\0/g, '\uFFFD');
					const rawValue = attributeMatch[2] || attributeMatch[4] || attributeMatch[7] || '';
					const value = rawValue ? XMLEncodeUtility.decodeHTMLAttributeValue(rawValue) : '';
					const attributes = this.nextElement![PropertySymbol.attributes];

					const ns = this.nextElement![PropertySymbol.namespaceURI];
					if (ns === NamespaceURI.svg || ns === NamespaceURI.mathML) {
						if (ns === NamespaceURI.mathML) {
							name = StringUtility.asciiLowerCase(name);
							if (name === 'definitionurl') name = 'definitionURL';
						}
						const nameParts = name.split(':');
						let namespaceURI = null;

						// In the SVG namespace, the attribute "xmlns" should be set to the "http://www.w3.org/2000/xmlns/" namespace and "xlink" to the "http://www.w3.org/1999/xlink" namespace.
						switch (nameParts[0]) {
							case 'xmlns':
								namespaceURI =
									!nameParts[1] || nameParts[1] === 'xlink' ? NamespaceURI.xmlns : null;
								break;
							case 'xml':
								if (['base', 'lang', 'space'].includes(nameParts[1])) namespaceURI = NamespaceURI.xml;
								break;
							case 'xlink':
								if (['actuate', 'arcrole', 'href', 'role', 'show', 'title', 'type'].includes(nameParts[1]))
									namespaceURI = NamespaceURI.xlink;
								break;
						}

						if (!attributes.getNamedItemNS(namespaceURI, namespaceURI ? nameParts[1] ?? name : name)) {
							const attribute = NodeFactory.createNode(this.rootDocument!, this.window.Attr);

							attribute[PropertySymbol.namespaceURI] = namespaceURI;
							attribute[PropertySymbol.name] = name;
							attribute[PropertySymbol.localName] =
								namespaceURI && nameParts[1] ? nameParts[1] : name;
							attribute[PropertySymbol.prefix] = namespaceURI && nameParts[1] ? nameParts[0] : null;
							attribute[PropertySymbol.value] = value;

							attributes[PropertySymbol.setNamedItem](attribute);
						} else if (this.nextElement![PropertySymbol.localName] === 'script') {
							duplicateScriptAttributes.add(this.nextElement);
						}
					} else if (!attributes.getNamedItem(name)) {
						const attributeItem = this.rootDocument!.createAttribute(name);
						attributeItem[PropertySymbol.value] = value;
						attributes[PropertySymbol.setNamedItem](attributeItem);
					} else if (this.nextElement![PropertySymbol.localName] === 'script') {
						duplicateScriptAttributes.add(this.nextElement);
					}

					this.startTagIndex += attributeMatch[0].length;
				} else if (
					!attributeMatch[1] &&
					((attributeMatch[3] && !attributeMatch[5]) || (attributeMatch[6] && !attributeMatch[8]))
				) {
					// End attribute apostrophe is missing (e.g. "attr='value" or 'attr="value').
					// We should continue to the next end of start tag match.
					return;
				}
			}
		}

		// A font start tag breaks out only when the complete attribute
		// token has color, face or size. Text in other attributes is inert.
		if (this.nextElement![PropertySymbol.localName] === 'font' &&
			this.nextElement![PropertySymbol.namespaceURI] !== NamespaceURI.html &&
			['color', 'face', 'size'].some(attr => this.nextElement!.hasAttribute(attr))) {
			const token = this.nextElement!;
			this.leaveForeignContent();
			const doc = this.currentNode![PropertySymbol.ownerDocument] ?? this.rootDocument!;
			this.nextElement = doc.createElementNS(NamespaceURI.html, 'font');
			for (const attr of token.attributes) this.nextElement.setAttribute(attr.name, attr.value);
		}

		const tagName = this.nextElement![PropertySymbol.tagName]!;
		const lowerTagName = tagName.toLowerCase();
		const config = this.nextElement![PropertySymbol.namespaceURI] === NamespaceURI.html
			? HTMLElementConfig[lowerTagName] : undefined;
		if (config && lowerTagName === 'form' && !this.hasTemplateContext()) {
			// Ignore nested forms only after consuming the complete attribute token.
			if (this.formElement) {
				this.startTagIndex = this.markupRegExp!.lastIndex;
				this.readState = MarkupReadStateEnum.any;
				return;
			}
			this.formElement = this.nextElement;
		}
		// A table closes an open paragraph only in standards and limited
		// quirks documents, including when inline elements intervene.
		const tableInParagraph = lowerTagName === 'table' && config &&
			(this.rootDocument![PropertySymbol.quirksMode] ?? !this.rootDocument!.doctype);
		if (lowerTagName === 'table' && config && !tableInParagraph) this.closeParagraph();
		// In body, a heading start tag closes a heading at the top of the
		// stack, even at a different level. A fragment context is not open.
		if (this.currentNode !== this.rootNode && tagName[0] === 'H' && /^H[1-6]$/.test(tagName) &&
			this.nextElement![PropertySymbol.namespaceURI] === NamespaceURI.html &&
			(<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.html &&
			/^H[1-6]$/.test(this.tagNameStack[this.tagNameStack.length - 1] || '')) {
			this.nodeStack.pop();
			this.tagNameStack.pop();
			this.currentNode = this.nodeStack[this.nodeStack.length - 1];
		}
		let previousCurrentNode: Node | null = null;

		while (previousCurrentNode !== this.rootNode) {
			const parentLowerTagName = (<Element>this.currentNode)[PropertySymbol.tagName]?.toLowerCase();
			const parentConfig = parentLowerTagName && (<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.html
				? HTMLElementConfig[parentLowerTagName] : null;

			if (previousCurrentNode === this.currentNode) {
				throw new Error(
					'Failed to parse HTML: The parser is stuck in an infinite loop. Please report this issue.'
				);
			}

			previousCurrentNode = this.currentNode;

			// Table insertion modes process script/style as in-head and template
			// with its own contents. Foster parenting them would bypass raw-text
			// parsing or detach the template from the table's insertion context.
			if (config && parentConfig &&
				((parentConfig.moveForbiddenDescendant &&
					(lowerTagName === 'script' || lowerTagName === 'style' || lowerTagName === 'template')) ||
					(parentLowerTagName === 'colgroup' && lowerTagName === 'template'))) break;

			// Some elements are not allowed to be nested (e.g. "<a><a></a></a>" is not allowed.).
			// Therefore we need to auto-close tags with the same name matching the config, so that it become valid (e.g. "<a></a><a></a>").
			if (
				(config?.contentModel === HTMLElementConfigContentModelEnum.noFirstLevelSelfDescendants &&
					this.tagNameStack[this.tagNameStack.length - 1] === tagName) ||
				parentConfig?.contentModel === HTMLElementConfigContentModelEnum.textOrComments ||
				(parentConfig?.contentModel ===
					HTMLElementConfigContentModelEnum.noForbiddenFirstLevelDescendants &&
					!(tableInParagraph && parentLowerTagName === 'p') &&
					parentConfig?.forbiddenDescendants?.includes(lowerTagName)) ||
				(parentConfig?.contentModel === HTMLElementConfigContentModelEnum.permittedDescendants &&
					!parentConfig?.permittedDescendants?.includes(lowerTagName) &&
					(!config ||
						!config.addPermittedParent ||
						(HTMLElementConfig[config.addPermittedParent].permittedParents &&
							!HTMLElementConfig[config.addPermittedParent!].permittedParents!.includes(
								parentLowerTagName!
							)) ||
						(HTMLElementConfig[config.addPermittedParent].permittedDescendants &&
							!HTMLElementConfig[config.addPermittedParent!].permittedDescendants!.includes(
								lowerTagName
							))))
			) {
				// We need to move forbidden elements inside <table> outside of the table if possible.
				// E.g. "<table><div><tr><td></td></tr></div></table>"" should become "<div></div><table><tbody><tr><td></td></tr></tbody></table>" (<tbody> is added as <tr> has addPermittedParent as config).
				if (
					parentConfig?.contentModel === HTMLElementConfigContentModelEnum.permittedDescendants &&
					parentConfig.moveForbiddenDescendant &&
					!parentConfig.moveForbiddenDescendant.exclude.includes(lowerTagName)
				) {
					if (lowerTagName === 'form') {
						// In-table forms stay in the table but are immediately popped.
						// Template contents retain this empty element too, without
						// changing the outer parser's form-element pointer.
						this.currentNode![PropertySymbol.appendChild](this.nextElement!, true);
						this.startTagIndex = this.markupRegExp!.lastIndex;
						this.readState = MarkupReadStateEnum.any;
						return;
					}
					// We add the element before the first element that is not forbidden.
					let before: Node | null = this.currentNode;
					while (before) {
						if (
							!before.parentNode ||
							!HTMLElementConfig[(<Element>before.parentNode)[PropertySymbol.localName]!]
								?.permittedDescendants ||
							HTMLElementConfig[
								(<Element>before.parentNode)[PropertySymbol.localName]!
							]?.permittedDescendants?.includes(lowerTagName)
						) {
							break;
						} else {
							before = before.parentNode;
						}
					}
					if (before && before.parentNode) {
						before.parentNode.insertBefore(this.nextElement!, before);
					} else {
						// If there is no element that is not forbidden, we append the element
						before!.appendChild(this.nextElement!);
					}
					this.startTagIndex = this.markupRegExp!.lastIndex;
					this.readState = MarkupReadStateEnum.any;
					return;
				}
				// This will close the current node
				// E.g. "<a><a></a></a>" will become "<a></a><a></a>"
				this.nodeStack.pop();
				this.tagNameStack.pop();
				this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
			} else if (
				config?.contentModel === HTMLElementConfigContentModelEnum.noSelfDescendants &&
				this.tagNameStack.includes(tagName) &&
				(lowerTagName !== 'a' || !this.hasFormattingMarkerAfter(this.tagNameStack.lastIndexOf(tagName)))
			) {
				while (this.currentNode !== this.rootNode) {
					if ((<Element>this.currentNode)[PropertySymbol.tagName] === tagName) {
						this.nodeStack.pop();
						this.tagNameStack.pop();
						this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
						break;
					}
					this.nodeStack.pop();
					this.tagNameStack.pop();
					this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
				}
			} else if (
				!this.isTemplateDocumentFragment &&
				config?.permittedParents &&
				!config.permittedParents.includes(parentLowerTagName!)
			) {
				// <thead>, <tbody> and <tfoot> are only allowed as children of <table>.
				// <tr> is only allowed as a child of <table>, <thead>, <tbody> and <tfoot>.
				// <tbody> should be added automatically when <tr> is added directly to the table.
				if (
					!config.addPermittedParent ||
					(HTMLElementConfig[config.addPermittedParent].permittedParents &&
						!HTMLElementConfig[config.addPermittedParent].permittedParents!.includes(
							parentLowerTagName!
						)) ||
					(HTMLElementConfig[config.addPermittedParent].permittedDescendants &&
						!HTMLElementConfig[config.addPermittedParent].permittedDescendants!.includes(
							lowerTagName
						))
				) {
					this.readState = MarkupReadStateEnum.any;
					this.startTagIndex = this.markupRegExp!.lastIndex;
					return;
				}

				const permittedParent = this.rootDocument!.createElement(config.addPermittedParent);

				this.currentNode![PropertySymbol.appendChild](permittedParent, true);
				this.nodeStack.push(permittedParent);
				this.tagNameStack.push(permittedParent[PropertySymbol.tagName]);
				this.currentNode = permittedParent;
			} else {
				break;
			}
		}

		// Appends the new element to its parent
		if (this.documentStructure) {
			const { documentElement, head, body } = this.documentStructure.nodes;
			const level = this.documentStructure.level;
			// Appends the new node to its parent and sets is as current node.

			// Raw text elements (e.g. <script>) should be appended after the raw text has been added as content to the element.
			// <html>, <head> and <body> are special elements with context constraints. They are already available in the document.
			if (
				(!config || (config.contentModel !== HTMLElementConfigContentModelEnum.rawText &&
					config.contentModel !== HTMLElementConfigContentModelEnum.rcdata)) &&
				this.nextElement !== documentElement &&
				this.nextElement !== head &&
				this.nextElement !== body
			) {
				// When parser mode is "htmlDocument", any element added directly to the document or document element should be added to the body.
				if (
					documentElement &&
					(this.currentNode === this.rootNode ||
						this.currentNode === documentElement ||
						(this.currentNode === head && level >= HTMLDocumentStructureLevelEnum.body))
				) {
					if (level < HTMLDocumentStructureLevelEnum.body) {
						this.documentStructure.level = HTMLDocumentStructureLevelEnum.afterBody;
					}
					body[PropertySymbol.appendChild](this.nextElement!, true);
				} else {
					this.currentNode![PropertySymbol.appendChild](this.nextElement!, true);
				}
			}
		} else {
			this.currentNode![PropertySymbol.appendChild](this.nextElement!, true);
		}

		// Sets the new element as the current node.

		if (
			!this.documentStructure ||
			this.nextElement !== this.documentStructure.nodes.body ||
			this.documentStructure.level <= HTMLDocumentStructureLevelEnum.body
		) {
			this.currentNode = this.nextElement;
			this.nodeStack.push(this.currentNode!);
			this.tagNameStack.push(tagName);

			if (this.documentStructure && this.nextElement === this.documentStructure.nodes.body) {
				this.documentStructure.level = HTMLDocumentStructureLevelEnum.afterBody;
			}

			// Check if the tag is a void element and should be closed immediately.
			// Elements in the SVG and MathML namespaces can be self-closed (e.g. "/>").
			// "/>" will be ignored in the HTML namespace.
			if (
				config?.contentModel === HTMLElementConfigContentModelEnum.noDescendants ||
				(isSelfClosed &&
					((<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.svg ||
						(<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.mathML))
			) {
				this.nodeStack.pop();
				this.tagNameStack.pop();
				this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
				this.readState = MarkupReadStateEnum.any;
			} else {
				this.ignoreLeadingLF = (lowerTagName === 'pre' || lowerTagName === 'listing') &&
					this.nextElement![PropertySymbol.namespaceURI] === NamespaceURI.html;
				// We will set the read state to "rawText" for raw text elements such as <script> and <style> elements.
				this.readState =
					config?.contentModel === HTMLElementConfigContentModelEnum.rawText
						? MarkupReadStateEnum.rawTextElement
						: MarkupReadStateEnum.any;
			}
		} else {
			this.readState = MarkupReadStateEnum.any;
		}

		this.startTagIndex = this.markupRegExp!.lastIndex;
	}

	// Formatting-list markers isolate anchors in fallback content, cells
	// and templates from the surrounding active formatting elements.
	private hasFormattingMarkerAfter(index: number): boolean {
		for (let i = this.tagNameStack.length - 1; i > index; i--) {
			switch (this.tagNameStack[i]) {
				case 'OBJECT': case 'APPLET': case 'MARQUEE': case 'TEMPLATE':
				case 'TD': case 'TH': case 'CAPTION':
					return true;
			}
		}
		return false;
	}

	/** The fragment context is not an open element. */
	private closeParagraph(): boolean {
		for (let i = this.nodeStack.length - 1; i > 0; i--) {
			const node = <Element>this.nodeStack[i];
			if (node[PropertySymbol.namespaceURI] !== NamespaceURI.html) break;
			const tag = this.tagNameStack[i];
			if (tag === 'P') {
				this.nodeStack.length = this.tagNameStack.length = i;
				this.currentNode = this.nodeStack[i - 1];
				return true;
			}
			if (tag && ['BUTTON', 'APPLET', 'CAPTION', 'HTML', 'TABLE', 'TD', 'TH', 'MARQUEE', 'OBJECT', 'TEMPLATE'].includes(tag)) break;
		}
		return false;
	}

	/**
	 * Parses end tag.
	 *
	 * @param tagName Tag name.
	 */
	private parseEndTag(tagName: string): void {
		const ns = (<Element>this.currentNode)[PropertySymbol.namespaceURI];
		if ((ns === NamespaceURI.svg || ns === NamespaceURI.mathML) && /^(?:p|br)$/i.test(tagName)) {
			this.leaveForeignContent();
		}
		if (tagName === 'p' || tagName === 'P') {
			if (this.closeParagraph()) return;
			// HTML's in-body rule inserts and immediately closes an empty
			// paragraph when there is no paragraph in button scope.
			const nodes = this.documentStructure?.nodes;
			const parent = nodes && (this.currentNode === this.rootNode || this.currentNode === nodes.documentElement ||
				this.currentNode === nodes.head) ? nodes.body : this.currentNode!;
			if (nodes && parent === nodes.body) this.documentStructure!.level = HTMLDocumentStructureLevelEnum.body;
			parent[PropertySymbol.appendChild](this.rootDocument!.createElement('p'), true);
			return;
		}
		if ((ns === NamespaceURI.svg || ns === NamespaceURI.mathML) && /^br$/i.test(tagName)) {
			this.currentNode![PropertySymbol.appendChild](this.rootDocument!.createElement('br'), true);
			return;
		}
		if (this.formElement && StringUtility.asciiLowerCase(tagName) === 'form' && !this.hasTemplateContext()) {
			let htmlContext = true;
			// A matching foreign <form> consumes its own end tag. Otherwise the
			// foreign-content rules hand it back to HTML processing, including
			// at foreignObject/MathML integration points. The parser's root is
			// a context node, not an open element which an end tag can close.
			for (let i = this.nodeStack.length - 1; i > 0; i--) {
				const node = <Element>this.nodeStack[i];
				if (node[PropertySymbol.namespaceURI] === NamespaceURI.html) break;
				if (StringUtility.asciiLowerCase(node[PropertySymbol.localName] || '') === 'form') {
					htmlContext = false;
					break;
				}
			}
			if (htmlContext) this.formElement = null;
		}
		// SVG elements are case-sensitive.
		const name =
			(<Element>this.currentNode)[PropertySymbol.namespaceURI] === NamespaceURI.html
				? StringUtility.asciiUpperCase(tagName)
				: SVGElementConfig[StringUtility.asciiLowerCase(tagName)]?.localName || tagName;
		// An end tag may close an element of the other namespace: </mtext> while inside an HTML
		// <span> in the mtext, or </p> while inside MathML. Foreign tag names are stored as
		// written, HTML ones in upper case, so the later of both spellings is the one closed.
		const foreign = SVGElementConfig[StringUtility.asciiLowerCase(tagName)]?.localName || StringUtility.asciiLowerCase(tagName);
		// Any heading end tag closes the nearest in-scope HTML heading.
		if (/^H[1-6]$/.test(name)) {
			for (let i = this.nodeStack.length - 1; i > 0; i--) {
				const node = <Element>this.nodeStack[i];
				if (node[PropertySymbol.namespaceURI] !== NamespaceURI.html) break;
				const tag = node[PropertySymbol.tagName] || '';
				if (/^H[1-6]$/.test(tag)) {
					this.nodeStack.length = this.tagNameStack.length = i;
					this.currentNode = this.nodeStack[i - 1];
					return;
				}
				if (['APPLET', 'CAPTION', 'HTML', 'TABLE', 'TD', 'TH', 'MARQUEE', 'OBJECT', 'TEMPLATE'].includes(tag)) return;
			}
		}
		const index = Math.max(
			this.tagNameStack.lastIndexOf(name),
			this.tagNameStack.lastIndexOf(StringUtility.asciiUpperCase(tagName)),
			this.tagNameStack.lastIndexOf(foreign)
		);

		// We close all tags up until the first tag that matches the end tag.
		if (index !== -1) {
			if (name === 'A' && this.hasFormattingMarkerAfter(index)) return;
			this.nodeStack.splice(index, this.nodeStack.length - index);
			this.tagNameStack.splice(index, this.tagNameStack.length - index);
			this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
		}
	}

	private hasTemplateContext(): boolean {
		return this.isTemplateDocumentFragment || this.nodeStack.some(node =>
			(<Element>node)[PropertySymbol.namespaceURI] === NamespaceURI.html &&
			(<Element>node)[PropertySymbol.localName] === 'template');
	}

	/**
	 * Parses comment.
	 *
	 * @param comment Comment.
	 */
	private parseComment(comment: string): void {
		const commentNode = this.rootDocument!.createComment(comment);

		if (this.documentStructure) {
			const level = this.documentStructure.level;
			const { documentElement, head, body } = this.documentStructure.nodes;

			// We need to add the comment node to the correct position in the document.
			let beforeNode: Node | null = null;
			if (this.currentNode === this.rootNode && level === HTMLDocumentStructureLevelEnum.root) {
				beforeNode = documentElement;
			} else if (
				this.currentNode === documentElement &&
				level === HTMLDocumentStructureLevelEnum.documentElement
			) {
				beforeNode = head;
			} else if (
				this.currentNode === documentElement &&
				level === HTMLDocumentStructureLevelEnum.head
			) {
				beforeNode = body;
			}

			this.currentNode![PropertySymbol.insertBefore](commentNode, beforeNode, true);
		} else {
			this.currentNode![PropertySymbol.appendChild](commentNode, true);
		}

		this.readState = MarkupReadStateEnum.any;
	}

	/**
	 * Parses document type.
	 *
	 * @param text Text.
	 */
	private parseDocumentType(text: string): void {
		const decodedText = XMLEncodeUtility.decodeHTMLEntities(text);

		if (this.documentStructure) {
			let { doctype } = this.documentStructure.nodes;
			const documentType = this.getDocumentType(decodedText);
			// Document type nodes are only allowed at the beginning of the document.
			if (documentType) {
				if (
					this.currentNode === this.rootNode &&
					this.documentStructure.level === HTMLDocumentStructureLevelEnum.root
				) {
					if (doctype) {
						doctype[PropertySymbol.name] = documentType.name;
						doctype[PropertySymbol.publicId] = documentType.publicId;
						doctype[PropertySymbol.systemId] = documentType.systemId;
					} else {
						doctype = (<Document>this.rootNode).implementation.createDocumentType(
							documentType.name,
							documentType.publicId,
							documentType.systemId
						);
						(<Document>this.rootNode).insertBefore(
							doctype,
							(<Document>this.rootNode).documentElement
						);
					}

					this.documentStructure.level = HTMLDocumentStructureLevelEnum.doctype;
				}
			} else {
				this.parseComment(decodedText);
			}
		} else {
			// Document type nodes are only allowed at the beginning of the document.
			if (!this.getDocumentType(decodedText)) {
				this.parseComment(decodedText);
			}
		}

		this.readState = MarkupReadStateEnum.any;
	}

	/**
	 * Parses raw text content for elements such as <script> and <style>.
	 *
	 * @param tagName End tag name.
	 * @param text Text.
	 */
	private parseRawTextElementContent(tagName: string, text: string): void {
		const upperTagName = StringUtility.asciiUpperCase(tagName);

		if (upperTagName !== (<Element>this.currentNode)[PropertySymbol.tagName]) {
			return;
		}

		// Scripts are not allowed to be executed when they are parsed using innerHTML, outerHTML, replaceWith() etc.
		// However, they are allowed to be executed when document.write() is used.
		// See: https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement
		if (upperTagName === 'SCRIPT') {
			(<HTMLScriptElement>this.currentNode)[PropertySymbol.disableEvaluation] =
				!this.evaluateScripts;
		} else if (upperTagName === 'LINK') {
			// An assumption that the same rule should be applied for the HTMLLinkElement is made here.
			(<HTMLLinkElement>this.currentNode)[PropertySymbol.disableEvaluation] = !this.evaluateScripts;
		}

		// Plain text elements such as <script> and <style> should only contain text.
		// Plain text elements should not decode entities. See #1564.
		if (upperTagName === 'TEXTAREA' || upperTagName === 'TITLE') {
			text = XMLEncodeUtility.decodeHTMLEntities(text.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD'));
			// The tree builder ignores one leading LF in a textarea start tag.
			if (upperTagName === 'TEXTAREA' && text.startsWith('\n')) text = text.slice(1);
		}
		this.currentNode![PropertySymbol.appendChild](this.rootDocument!.createTextNode(text), true);

		const rawTextElement = this.currentNode;

		this.nodeStack.pop();
		this.tagNameStack.pop();
		this.currentNode = this.nodeStack[this.nodeStack.length - 1] || this.rootNode;
		this.readState = MarkupReadStateEnum.any;

		// Appends the raw text element to its parent.

		if (this.documentStructure) {
			const { documentElement, body } = this.documentStructure.nodes;

			// When parser mode is "htmlDocument", any element added directly to the document or document element should be added to the body.
			if (
				documentElement &&
				(this.currentNode === this.rootNode || this.currentNode === documentElement)
			) {
				body[PropertySymbol.appendChild](rawTextElement!, true);
			} else {
				this.currentNode[PropertySymbol.appendChild](rawTextElement!, true);
			}
		} else {
			this.currentNode[PropertySymbol.appendChild](rawTextElement!, true);
		}
	}

	private leaveForeignContent(): void {
		while (this.nodeStack.length > 1) {
			const p = <Element>this.currentNode;
			if (p[PropertySymbol.namespaceURI] === NamespaceURI.html || integrationPoint(p)) break;
			this.nodeStack.pop();
			this.tagNameStack.pop();
			this.currentNode = this.nodeStack[this.nodeStack.length - 1];
		}
	}

	// A body token or non-metadata content implicitly ends "in head".
	// Keep the precreated body on the stack so later raw text is appended
	// to the body too, even when the source omits the closing head tag.
	private leaveHead(): void {
		this.currentNode = this.documentStructure!.nodes.body;
		this.nodeStack[this.nodeStack.length - 1] = this.currentNode;
		this.tagNameStack[this.tagNameStack.length - 1] = 'BODY';
		this.documentStructure!.level = HTMLDocumentStructureLevelEnum.afterBody;
	}

	/**
	 * Creates an element or returns a reference to it.
	 *
	 * @param tagName Tag name.
	 */
	private getStartTagElement(tagName: string): Element | null {
		const lowerTagName = StringUtility.asciiLowerCase(tagName);
		if (this.documentStructure && this.currentNode === this.documentStructure.nodes.head &&
			!['html', 'head', 'base', 'basefont', 'bgsound', 'link', 'meta', 'noframes', 'noscript',
				'script', 'style', 'template', 'title'].includes(lowerTagName)) {
			this.leaveHead();
		}
		const ns = (<Element>this.currentNode)[PropertySymbol.namespaceURI];
		const breakout = (ns === NamespaceURI.svg || ns === NamespaceURI.mathML) &&
			HTML_BREAKOUT.has(lowerTagName) && !integrationPoint(<Element>this.currentNode);
		if (breakout) this.leaveForeignContent();
		const parent = this.currentNode!;
		const context = parent instanceof this.window.HTMLTemplateElement ? parent.content : parent;
		const document = parent instanceof this.window.HTMLTemplateElement
			? parent.content.ownerDocument : parent[PropertySymbol.ownerDocument] ?? this.rootDocument!;
		const selectedRegistry = registryForNode(context);
		const registryOptions = selectedRegistry === registryForDocument(document)
			&& !(selectedRegistry === null && hasRegistryAssignment(context))
			? undefined : creationOptionsForRegistry(selectedRegistry);

		// NamespaceURI is inherited from the parent element.
		const namespaceURI = breakout ? NamespaceURI.html : (<Element>this.currentNode)[PropertySymbol.namespaceURI];

		// NamespaceURI should be SVG when the tag name is "svg" (even in XML mode).
		if (lowerTagName === 'svg') {
			return document.createElementNS(NamespaceURI.svg, 'svg', registryOptions);
		}

		if (namespaceURI === NamespaceURI.svg &&
			!['foreignObject', 'desc', 'title'].includes((<Element>parent)[PropertySymbol.localName])) {
			return document.createElementNS(
				NamespaceURI.svg,
				SVGElementConfig[lowerTagName]?.localName || lowerTagName, registryOptions
			);
		}

		// "math" starts MathML content, and MathML descendants stay in the MathML namespace
		// (HTML §13.2.6.5). The token elements mi, mo, mn, ms and mtext are text integration
		// points: other than mglyph and malignmark, a start tag inside them is HTML again.
		if (lowerTagName === 'math') {
			return document.createElementNS(NamespaceURI.mathML, 'math', registryOptions);
		}

		if (namespaceURI === NamespaceURI.mathML) {
			const textException = (lowerTagName === 'mglyph' || lowerTagName === 'malignmark') &&
				(<Element>parent)[PropertySymbol.localName] !== 'annotation-xml';
			if (textException || !integrationPoint(<Element>parent)) {
				return document.createElementNS(NamespaceURI.mathML, lowerTagName, registryOptions);
			}
		}

		// New element.
		switch (lowerTagName) {
			case 'frameset':
				// The frameset-ok transition requires an actual body in the open
				// element stack. HTML fragments have only a context element.
				return this.documentStructure ? document.createElementNS(NamespaceURI.html, 'frameset', registryOptions) : null;
			case 'image':
				// The legacy HTML token is an alias for img. SVG image was
				// already handled above, and createElement is unaffected.
				return document.createElementNS(NamespaceURI.html, 'img', registryOptions);
			case 'html':
				if (!this.documentStructure) {
					return null;
				}
				if (this.documentStructure.level < HTMLDocumentStructureLevelEnum.documentElement) {
					this.documentStructure.level = HTMLDocumentStructureLevelEnum.documentElement;
				}
				return this.documentStructure.nodes.documentElement ?? null;
			case 'head':
				if (!this.documentStructure) {
					return null;
				}
				if (this.documentStructure.level >= HTMLDocumentStructureLevelEnum.head) return null;
				this.documentStructure.level = HTMLDocumentStructureLevelEnum.head;
				return this.documentStructure.nodes.head ?? null;
			case 'body':
				if (!this.documentStructure) {
					return null;
				}
				if (this.documentStructure.level < HTMLDocumentStructureLevelEnum.body) {
					this.documentStructure.level = HTMLDocumentStructureLevelEnum.body;
				}
				return this.documentStructure.nodes.body ?? null;
			default:
				return document.createElementNS(NamespaceURI.html, lowerTagName, registryOptions);
		}
	}

	/**
	 * Returns document type.
	 *
	 * @param value Value.
	 * @returns Document type.
	 */
	private getDocumentType(value: string): IDocumentType | null {
		if (!value.toUpperCase().startsWith('DOCTYPE')) {
			return null;
		}

		const docTypeSplit = value.split(SPACE_REGEXP);

		if (docTypeSplit.length <= 1) {
			return null;
		}

		const docTypeString = docTypeSplit.slice(1).join(' ');
		const attributes = [];
		const attributeRegExp = new RegExp(DOCUMENT_TYPE_ATTRIBUTE_REGEXP, 'gm');
		const isPublic = docTypeString.toUpperCase().includes('PUBLIC');
		let attributeMatch;

		while ((attributeMatch = attributeRegExp.exec(docTypeString))) {
			attributes.push(attributeMatch[1]);
		}

		const publicId = isPublic ? attributes[0] || '' : '';
		const systemId = isPublic ? attributes[1] || '' : attributes[0] || '';

		return {
			name: docTypeSplit[1].toLowerCase(),
			publicId,
			systemId
		};
	}
}
