/* To samo, co daje stronie Photino: window.external.sendMessage i receiveMessage. Strona pochodzi tylko z programu (127.0.0.1). */
const { ipcRenderer } = require('electron'); const listeners = [], early = [];
ipcRenderer.on('msg', (e, v) => { if (listeners.length) listeners.forEach((f) => f(v)); else early.push(v); });
window.external.sendMessage = (v) => ipcRenderer.send('msg', String(v));
window.external.receiveMessage = (f) => { listeners.push(f); early.splice(0).forEach((v) => f(v)); };
