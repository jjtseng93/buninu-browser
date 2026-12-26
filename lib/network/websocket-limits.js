// Shared by the page-side stream writer and the host's IPC boundary.
// The host validates messages independently of the sender.
export const MAX_WEB_SOCKETS=64;
export const MAX_WEB_SOCKET_MESSAGE=16*1024*1024;
