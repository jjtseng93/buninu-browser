import {NetworkService} from "../../lib/network/network-service.js";
import {HostResolver} from "../../lib/network/resolver.js";

const seen = {proxy:[], direct:[], dns:[]};
const direct = Bun.serve({hostname:"127.0.0.1", port:0, fetch(request) {
  seen.direct.push(new URL(request.url).hostname);
  return new Response("ok");
}});
const proxy = Bun.listen({hostname:"127.0.0.1", port:0, socket:{
  open(socket) { socket.data = ""; },
  data(socket, bytes) {
    socket.data += bytes.toString();
    if (!socket.data.includes("\r\n\r\n")) return;
    const line = socket.data.split("\r\n")[0];
    seen.proxy.push(line);
    const response = line.startsWith("CONNECT ") ? "403 Forbidden"
      : "302 Found\r\nLocation: http://app.internal.invalid:" + direct.port + "/end";
    socket.end("HTTP/1.1 " + response + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  },
}});
try {
  for (const key of ["http_proxy","https_proxy","no_proxy","all_proxy","ALL_PROXY"]) delete process.env[key];
  process.env.HTTP_PROXY = process.env.HTTPS_PROXY = "http://127.0.0.1:" + proxy.port;
  process.env.NO_PROXY = "internal.invalid";
  const resolver = new HostResolver({lookup:async(name,{family})=>{
    seen.dns.push([name,family]);
    return family === 4 ? [{address:"127.0.0.1",family}] : [];
  }});
  const network = new NetworkService({resolver});
  await network.navigate("http://outside.invalid/start");
  await network.navigate("http://app.localhost:" + direct.port + "/");
  await network.navigate("https://secure.invalid/").then(
    () => { throw Error("expected tunnel failure"); }, () => {});
  console.log(JSON.stringify(seen));
} finally {
  proxy.stop(true);
  direct.stop(true);
}
