const {app, BrowserWindow, session} = require('electron');
const path = require('node:path');
let main;
function openWindow() {
  main = new BrowserWindow({
    title: app.getName(), show: false, width: 1320, height: 880, minWidth: 720, minHeight: 540,
    backgroundColor: '#14213d', autoHideMenuBar: true,
    webPreferences: {nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false}
  });
  const view = main.webContents;
  view.setWindowOpenHandler(() => ({action:'deny'}));
  view.on('will-navigate', event => event.preventDefault());
  main.once('ready-to-show', () => main.show());
  main.on('closed', () => { main = null; });
  main.loadFile(path.join(__dirname, 'index.html')).then(async () => {
    if (process.argv.includes('--desktop-test')) {
      const ok = await view.executeJavaScript("document.querySelector('main') !== null && document.querySelectorAll('button').length > 5");
      app.exit(ok ? 0 : 1);
    }
  }).catch(() => app.exit(1));
}
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _name, respond) => respond(false));
  session.defaultSession.webRequest.onBeforeRequest({urls: ['http://*/*','https://*/*','ws://*/*','wss://*/*']}, (_details,cb) => cb({cancel:true}));
  openWindow();
  app.on('activate',()=>{ if (!main) openWindow(); });
});
app.on('window-all-closed',()=>{ if (process.platform !== 'darwin') app.quit(); });
