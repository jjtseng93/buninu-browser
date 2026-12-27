import { createInertWindow } from '../happy-dom/parser.js';
import { loadQmlGraph } from './loader.js';
import { generateQmlProgram } from './compiler.js';

/** Asynchronous import preparation uses the browser's existing resource bridge. */
export async function loadQmlDocument(source, url, options = {}) {
  try {
    if (options.scripting === false)
      return createQmlDocument(source, url, options);
    const graph = await loadQmlGraph(
      source,
      url,
      options.fetchResource,
      options,
    );
    return createQmlDocument(source, url, { ...options, graph });
  } catch (error) {
    return createQmlDocument(source, url, { ...options, error });
  }
}

/** Build actual DOM nodes. Import ASTs are discarded after compiling the page. */
export function createQmlDocument(
  source,
  url,
  {
    scripting = true,
    graph = null,
    error = null,
    component = false,
    externalSingletons = [],
  } = {},
) {
  const window = createInertWindow(url),
    document = window.document;
  document.body.style.cssText = 'margin:0;overflow:hidden';
  try {
    if (error) throw error;
    if (!scripting)
      throw Error('QML rendering requires page scripting; source shown below.');
    const scriptElement = document.createElement('script');
    scriptElement.textContent = generateQmlProgram(source, url, {graph, component, externalSingletons, document});
    document.body.appendChild(scriptElement);
  } catch (error) {
    document.body.replaceChildren();
    document.body.style.cssText = 'margin:16px';
    const heading = document.createElement('h1');
    heading.textContent = 'QML experiment';
    const message = document.createElement('p');
    message.textContent = String(error.message);
    const pre = document.createElement('pre');
    pre.textContent = source;
    document.body.append(heading, message, pre);
  }
  return { window, document };
}
