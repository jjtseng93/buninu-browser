import { ProfileStore } from "./store.js";

const store = new ProfileStore();
self.onmessage = ({ data: { id, method, params } }) => {
  try {
    self.postMessage({ id, result: store[method](params) });
  } catch (error) {
    self.postMessage({ id, error: error.message, code: error.code });
  }
};
