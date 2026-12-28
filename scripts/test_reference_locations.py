"""Check country-domain lookup and the actual Jekyll location resolution."""

from html.parser import HTMLParser
import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
LOOKUP = ROOT / '_data' / 'reference_countries.json'


class CountryLookupTests(unittest.TestCase):
    def test_country_points_and_codes_are_valid(self):
        countries = json.loads(LOOKUP.read_text())['countries']
        for domain, location in countries.items():
            with self.subTest(domain=domain):
                self.assertRegex(domain, r'^[a-z]{2}$')
                self.assertRegex(location['country_code'], r'^[A-Z]{2}$')
                self.assertTrue(location['country'])
                self.assertTrue(math.isfinite(location['lat']) and -90 <= location['lat'] <= 90)
                self.assertTrue(math.isfinite(location['lon']) and -180 <= location['lon'] <= 180)
        for domain, code in [('br', 'BR'), ('cn', 'CN'), ('us', 'US'), ('uk', 'GB'), ('gb', 'GB'), ('me', 'ME')]:
            self.assertEqual(countries[domain]['country_code'], code)
        self.assertNotIn('com', countries)
        self.assertNotIn('org', countries)


class RenderedLocations(HTMLParser):
    def __init__(self):
        super().__init__()
        self.cards = {}
        self.in_snapshot = False
        self.snapshot = ''
        self.snapshots = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'article' and 'data-reference-id' in attrs:
            self.cards[attrs['data-reference-id']] = attrs
        if tag == 'script' and 'data-reference-data' in attrs:
            self.in_snapshot = True
            self.snapshots += 1

    def handle_endtag(self, tag):
        if tag == 'script':
            self.in_snapshot = False

    def handle_data(self, data):
        if self.in_snapshot:
            self.snapshot += data


@unittest.skipUnless(shutil.which('jekyll'), 'Jekyll is needed for template integration checks')
class ReferenceLocationRenderingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temporary.cleanup)
        directory = Path(cls.temporary.name)
        source, output = directory / 'source', directory / 'output'
        (source / '_data').mkdir(parents=True)
        (source / '_layouts').mkdir()
        (source / '_layouts' / 'default.html').write_text('{{ content }}')
        (source / '_config.yml').write_text('url: https://example.org\n')
        shutil.copyfile(ROOT / 'references.html', source / 'references.html')
        shutil.copyfile(LOOKUP, source / '_data' / LOOKUP.name)
        samples = [('brazil', 'https://lab.example.com.br/article'),
                   ('china', 'https://lab.example.cn/article'),
                   ('uk', 'https://lab.example.co.uk/article'),
                   ('uppercase', 'https://LAB.EXAMPLE.CN:443/article'),
                   ('generic', 'https://example.com/article'),
                   ('unknown', 'https://example.invalid/article'),
                   ('montenegro', 'https://example.me/article'),
                   ('explicit', 'https://example.cn/article')]
        cls.entries = [{'id': slug, 'title': 'Reference </script><script>example</script>', 'category': 'research',
                        'publisher': 'Example', 'url': url, 'published_on': None, 'verified_on': '2025-01-02',
                        'summary': 'Test reference.', 'evidence_url': url, 'tags': [], 'location': None} for slug, url in samples]
        cls.entries[-1]['location'] = {'country_code': 'GB', 'country': 'United Kingdom', 'label': 'Recorded location',
                                      'lat': 51.5, 'lon': -0.1, 'source_url': 'https://example.org/contact'}
        (source / '_data' / 'references.json').write_text(json.dumps({'version': 1, 'updated_on': '2025-01-02', 'entries': cls.entries}))
        result = subprocess.run(['jekyll', 'build', '--source', str(source), '--destination', str(output)],
                                capture_output=True, text=True, cwd=directory)
        if result.returncode:
            raise RuntimeError(result.stdout + result.stderr)
        cls.rendered = RenderedLocations()
        cls.rendered.feed((output / 'references' / 'index.html').read_text())

    def test_country_domains_are_inferred(self):
        for slug, code in [('brazil', 'BR'), ('china', 'CN'), ('uk', 'GB'), ('uppercase', 'CN'), ('montenegro', 'ME')]:
            with self.subTest(slug=slug):
                card = self.rendered.cards[slug]
                self.assertEqual(card['data-country'], code)
                self.assertEqual(card['data-location-origin'], 'domain')

    def test_unknown_and_generic_domains_use_usa_default(self):
        for slug in ['unknown', 'generic']:
            self.assertEqual(self.rendered.cards[slug]['data-country'], 'US')
            self.assertEqual(self.rendered.cards[slug]['data-location-origin'], 'default')

    def test_recorded_location_has_priority_over_domain(self):
        card = self.rendered.cards['explicit']
        self.assertEqual(card['data-country'], 'GB')
        self.assertEqual(card['data-location-origin'], 'recorded')
        self.assertEqual(float(card['data-lat']), 51.5)

    def test_all_records_have_usable_map_coordinates(self):
        for card in self.rendered.cards.values():
            self.assertTrue(-90 <= float(card['data-lat']) <= 90)
            self.assertTrue(-180 <= float(card['data-lon']) <= 180)

    def test_inline_snapshot_preserves_source_data_and_escapes_script_endings(self):
        self.assertEqual(self.rendered.snapshots, 1)
        self.assertNotIn('<', self.rendered.snapshot)
        self.assertEqual(json.loads(self.rendered.snapshot)['entries'], self.entries)


if __name__ == '__main__':
    unittest.main()
