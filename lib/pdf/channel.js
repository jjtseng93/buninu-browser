import {createPdfSession, PDF_BYTE_LIMIT} from "./session.js";

// The controller supplies the bytes, name and download authority. No renderer
// message can provide a path, choose another document or replace the original.
export function pdfDocument({bytes, name}, url, download) {
  let session, closed = false;
  async function request(command) {
    if (closed) throw Error("PDF closed");
    const original = command.type === "original";
    const save = command.type === "save";
    if ((original || save) && !download) throw Error("Downloads disabled.");
    if (!original) session ??= createPdfSession(bytes);
    const data = original ? bytes : await session.request(command);
    if (closed) throw Error("PDF closed");
    if (!save && !original) return data;
    const filename = original ? name : name.replace(/\.pdf$/i, "") + "-edited.pdf";
    const result = await download({url, name:filename, data});
    if (!result?.path) throw Error("Download canceled or failed.");
    return true;
  }
  return {
    info:{download:!!download, large:bytes.length > PDF_BYTE_LIMIT},
    request,
    close() { closed = true; session?.close(); },
  };
}

// Private renderer IPC. Requests belong to a single document generation,
// even when a same-origin navigation reuses the process.
export function pdfChannel(send) {
  const pending = new Map();
  let id = 0, generation;
  return {
    reset(epoch) {
      generation = epoch;
      for (const {reject} of pending.values()) reject(Error("PDF closed"));
      pending.clear();
    },
    request(command) {
      return new Promise((resolve, reject) => {
        pending.set(++id, {resolve,reject});
        try { send({type:"pdf", id, generation, command}); }
        catch (error) { pending.delete(id); reject(error); }
      });
    },
    receive(message) {
      const item = pending.get(message.id);
      if (!item || message.generation !== generation) return;
      pending.delete(message.id);
      if (message.error) item.reject(Error(message.error));
      else item.resolve(message.result);
    },
  };
}
