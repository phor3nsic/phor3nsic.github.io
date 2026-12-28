"""Import behavior: no lost records, no duplicates, no partial invalid writes."""

from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from references import ARCHIVE, merge, validate_archive, validate_entries


class ReferenceImportTests(unittest.TestCase):
    def setUp(self):
        self.entry = {
            'id': 'sample-reference', 'title': 'Sample public reference', 'category': 'research',
            'publisher': 'Example publisher', 'url': 'https://example.org/research',
            'published_on': '2025-01-01', 'verified_on': '2025-01-02', 'summary': 'A verified reference.',
            'evidence_url': 'https://example.org/research', 'tags': ['Research'],
            'location': {'country_code': 'GB', 'country': 'United Kingdom', 'label': 'Example publisher',
                         'lat': 53.3, 'lon': -2.37, 'source_url': 'https://example.org/contact'}
        }
        self.archive = {'version': 1, 'updated_on': '2025-01-02', 'entries': [deepcopy(self.entry),
                        {**self.entry, 'id': 'sample-unmapped', 'url': 'https://example.org/unmapped', 'location': None}]}

    def new_entry(self):
        return {**self.entry, 'id': 'new-public-citation', 'url': 'https://example.org/citation', 'location': None}

    def test_checked_in_archive_is_valid(self):
        validate_archive(json.loads(ARCHIVE.read_text(encoding='utf-8')))

    def test_unmapped_first_record_does_not_break_updates(self):
        self.archive['entries'].reverse()
        updated = {**self.entry, 'summary': 'Updated public reference.'}
        result = merge(self.archive, [updated])
        self.assertEqual(len(result['entries']), 2)
        self.assertIn(updated, result['entries'])

    def test_import_preserves_existing_records(self):
        result = merge(self.archive, [self.new_entry()])
        self.assertEqual(len(result['entries']), len(self.archive['entries']) + 1)
        self.assertTrue(all(entry in result['entries'] for entry in self.archive['entries']))

    def test_repeat_import_does_not_change_archive(self):
        result = merge(self.archive, [self.new_entry()])
        self.assertEqual(merge(result, [self.new_entry()]), result)

    def test_empty_batch_preserves_order_and_update_date(self):
        self.assertEqual(merge(self.archive, {'entries': []}), self.archive)

    def test_known_source_keeps_stable_id(self):
        incoming = {**self.entry, 'id': 'another-generated-slug', 'summary': 'Updated source description.'}
        result = merge(self.archive, [incoming])
        self.assertEqual(len(result['entries']), len(self.archive['entries']))
        record = next(entry for entry in result['entries'] if entry['id'] == self.entry['id'])
        self.assertEqual(record['summary'], incoming['summary'])

    def test_duplicate_in_batch_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            merge(self.archive, [self.new_entry(), self.new_entry()])

    def test_conflicting_id_and_source_are_rejected(self):
        incoming = {**self.entry, 'url': self.archive['entries'][1]['url'], 'category': self.archive['entries'][1]['category']}
        with self.assertRaisesRegex(ValueError, 'Conflicting'):
            merge(self.archive, [incoming])

    def test_non_http_link_is_rejected(self):
        with self.assertRaises(ValueError):
            validate_entries([{**self.entry, 'url': 'javascript:alert(1)'}])

    def test_unknown_location_and_publication_date_are_allowed(self):
        validate_entries([{**self.entry, 'published_on': None, 'location': None}])

    def test_nonfinite_and_boolean_coordinates_are_rejected(self):
        for value in [float('nan'), float('inf'), True, 91]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_entries([{**self.entry, 'location': {**self.entry['location'], 'lat': value}}])

    def test_future_verification_date_is_rejected(self):
        with self.assertRaises(ValueError):
            validate_entries([{**self.entry, 'verified_on': (date.today() + timedelta(days=1)).isoformat()}])

    def test_invalid_batch_never_partially_writes(self):
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory, 'references.json')
            batch = Path(directory, 'batch.json')
            original = ARCHIVE.read_bytes()
            archive.write_bytes(original)
            batch.write_text(json.dumps([self.new_entry(), {**self.entry, 'category': 'invalid'}]))
            process = subprocess.run([sys.executable, str(Path(__file__).with_name('references.py')),
                                      'import', str(batch), '--archive', str(archive)], capture_output=True)
            self.assertNotEqual(process.returncode, 0)
            self.assertEqual(archive.read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
