# Сборка тестовой страницы tests/production.e2e.html из app/index.html и tests/production.e2e.js.
# Запуск: python tests/build-e2e.py   (нужен только при изменении тестов; готовый html уже в репозитории)
import io, os, sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
html = io.open(os.path.join(root, "app", "index.html"), "r", encoding="utf-8", newline="").read()
js = io.open(os.path.join(here, "production.e2e.js"), "r", encoding="utf-8", newline="").read()
assert "</body>" in html and "<head>" in html
html = html.replace("<head>", '<head>\n<base href="../app/">', 1)
html = html.replace("</body>", "<script>\n" + js + "\n</script>\n</body>")
out = os.path.join(here, "production.e2e.html")
io.open(out, "w", encoding="utf-8", newline="\n").write(html)
print("built", out, len(html), "bytes")
