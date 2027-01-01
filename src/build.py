import base64, pathlib, sys
here = pathlib.Path(__file__).parent
libs = pathlib.Path(sys.argv[1])
t = (here/'template.html').read_text()
def safe(js):
    js = js.replace('</script', '<\\/script').replace('<!--', '<\\!--')
    js = js.replace('\ufffd', '\\ufffd')
    return js
pdfjs = (libs/'pdfjs-dist-3.11.174/package/legacy/build/pdf.min.js').read_text()
pdflib = (libs/'pdf-lib-1.17.1/package/dist/pdf-lib.min.js').read_text()
worker = base64.b64encode((libs/'pdfjs-dist-3.11.174/package/legacy/build/pdf.worker.min.js').read_bytes()).decode()
parts = [p for p in ['app.js', 'ocr.js', 'detect.js', 'types.js', 'store.js', 'students.js'] if (here/p).exists()]
app = "{\n'use strict';\n" + "\n".join((here/p).read_text() for p in parts) + "\n}\n"
for name, val in [('PDFJS', safe(pdfjs)), ('PDFLIB', safe(pdflib)), ('WORKER', worker), ('APP', safe(app))]:
    t = t.replace('/*%s*/' % name, val, 1)
out = here.parent/'exam-maker.html'
out.write_text(t)
print(out, out.stat().st_size, parts)
