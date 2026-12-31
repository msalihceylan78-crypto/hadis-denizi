import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PDF_DIR = path.resolve(__dirname, '../kaynaklar hadis/pdf-kitaplar');
const PUBLIC_PDF_DIR = path.resolve(__dirname, 'public/pdf');

function pdfServePlugin(): Plugin {
  const middleware = (req: any, res: any, next: any) => {
    const urlPath = (req.url || '').split('?')[0];
    if (!urlPath.startsWith('/pdf/')) return next();
    const fileName = path.basename(decodeURIComponent(urlPath.slice('/pdf/'.length)));
    if (!fileName.endsWith('.pdf')) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
    const target = path.join(PDF_DIR, fileName);
    if (!target.startsWith(PDF_DIR) || !fs.existsSync(target)) {
      res.statusCode = 404;
      res.end('PDF not found');
      return;
    }
    const stat = fs.statSync(target);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.end();
      return;
    }
    fs.createReadStream(target).pipe(res);
  };

  return {
    name: 'buhari-pdf-server',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ command }) => {
  const hasLocalPdf =
    fs.existsSync(path.join(PUBLIC_PDF_DIR, 'kitap-001.pdf')) ||
    process.env.VITE_ENABLE_PDF === 'true' ||
    (command !== 'build' && fs.existsSync(path.join(PDF_DIR, 'kitap-001.pdf')));

  return {
    base: './',
    define: {
      __HAS_LOCAL_PDF__: JSON.stringify(hasLocalPdf),
    },
    plugins: [pdfServePlugin()],
    server: {
      port: 5174,
      strictPort: true,
    },
    preview: {
      port: 4174,
      strictPort: true,
    },
  };
});
