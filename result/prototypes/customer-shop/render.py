import sys, pathlib
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).parent
out = pathlib.Path(sys.argv[1])
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1560, 'height': 960}, device_scale_factor=1)
    names = {'customer': '1-customer', 'backoffice': '2-backoffice', 'realweek': '3-real-week', 'purchasing': '4-purchasing', 'negotiation': '5-negotiation'}
    for name in names:
        pg.set_viewport_size({'width': 1560, 'height': 960}); pg.goto((here / f'{name}.html').as_uri()); pg.wait_for_timeout(300)
        w = pg.evaluate('document.documentElement.scrollWidth')
        if name == 'purchasing': w = 1940
        if name == 'negotiation': w = 2350; pg.set_viewport_size({'width': max(1560, w + 30), 'height': 960}); pg.wait_for_timeout(100)
        pg.screenshot(path=str(out / f'stockvia-shop-{names[name]}.png'), full_page=True)
    b.close()
print('rendered')
