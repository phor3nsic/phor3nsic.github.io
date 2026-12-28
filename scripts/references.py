#!/usr/bin/env python3
"""Validate and merge public references. Uses only the Python standard library."""

import argparse
from datetime import date
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import urlsplit, urlunsplit

ARCHIVE = Path(__file__).resolve().parents[1] / '_data' / 'references.json'
CATEGORIES = {'cve', 'recognition', 'mention', 'research'}
FIELDS = {'id', 'title', 'category', 'publisher', 'url', 'published_on', 'verified_on', 'summary', 'evidence_url', 'tags', 'location'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(value, label, limit=650):
    require(isinstance(value, str) and bool(value.strip()) and len(value) <= limit,
            f'{label}: expected nonempty text of at most {limit} characters')


def http_url(value, label):
    text(value, label, 2048)
    require(not any(char.isspace() or ord(char) < 32 for char in value), f'{label}: whitespace is not allowed')
    parsed = urlsplit(value)
    require(parsed.scheme in ('http', 'https') and bool(parsed.hostname) and not parsed.username and not parsed.password,
            f'{label}: expected a public HTTP(S) source URL without credentials')
    return urlunsplit((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip('/'), parsed.query, ''))


def calendar_date(value, label, nullable=False):
    if value is None and nullable:
        return
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value), f'{label}: use YYYY-MM-DD')
    require(date.fromisoformat(value) <= date.today(), f'{label}: future dates are not allowed')


def validate_entry(entry):
    require(isinstance(entry, dict), 'Each reference must be an object')
    require(set(entry) == FIELDS, f'Reference fields must be exactly: {", ".join(sorted(FIELDS))}')
    text(entry['id'], 'id', 100)
    require(re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', entry['id']), 'id: use a stable lowercase slug')
    for field, limit in [('title', 220), ('publisher', 120), ('summary', 650)]:
        text(entry[field], field, limit)
    require(isinstance(entry['category'], str) and entry['category'] in CATEGORIES,
            'category: use cve, recognition, mention, or research')
    for field in ['url', 'evidence_url']:
        http_url(entry[field], field)
    calendar_date(entry['published_on'], 'published_on', nullable=True)
    calendar_date(entry['verified_on'], 'verified_on')
    if entry['published_on']:
        require(entry['published_on'] <= entry['verified_on'], 'verified_on cannot precede publication')
    require(isinstance(entry['tags'], list) and len(entry['tags']) <= 12, 'tags: use a list of at most 12 strings')
    for tag in entry['tags']:
        text(tag, 'tag', 80)
    location = entry['location']
    if location is not None:
        require(isinstance(location, dict) and set(location) == {'country_code', 'country', 'label', 'lat', 'lon', 'source_url'},
                'location: use country_code, country, label, lat, lon, source_url, or null')
        require(isinstance(location['country_code'], str) and re.fullmatch(r'[A-Z]{2}', location['country_code']),
                'country_code: use a two-letter uppercase country code')
        for field in ['country', 'label']:
            text(location[field], f'location.{field}', 120)
        for field, limit in [('lat', 90), ('lon', 180)]:
            value = location[field]
            require(type(value) in (int, float) and math.isfinite(value) and -limit <= value <= limit,
                    f'location.{field}: invalid coordinate')
        http_url(location['source_url'], 'location.source_url')
    return entry


def source_key(entry):
    return entry['category'], http_url(entry['url'], 'url')


def validate_entries(entries):
    require(isinstance(entries, list), 'entries must be an array')
    ids, sources = set(), set()
    for entry in entries:
        validate_entry(entry)
        require(entry['id'] not in ids, f'Duplicate id: {entry["id"]}')
        require(source_key(entry) not in sources, f'Duplicate source in category: {entry["url"]}')
        ids.add(entry['id'])
        sources.add(source_key(entry))
    return entries


def validate_archive(archive):
    require(isinstance(archive, dict) and set(archive) == {'version', 'updated_on', 'entries'},
            'Archive must have version, updated_on, and entries')
    require(type(archive['version']) is int and archive['version'] == 1, 'Unsupported archive version')
    calendar_date(archive['updated_on'], 'updated_on')
    validate_entries(archive['entries'])
    return archive


def merge(archive, batch):
    validate_archive(archive)
    incoming = batch.get('entries') if isinstance(batch, dict) else batch
    validate_entries(incoming)
    merged = {entry['id']: entry for entry in archive['entries']}
    by_source = {source_key(entry): entry['id'] for entry in archive['entries']}
    for entry in incoming:
        key = source_key(entry)
        existing_id = by_source.get(key, entry['id'])
        require(entry['id'] not in merged or existing_id == entry['id'],
                f'Conflicting id and source: {entry["id"]}')
        if existing_id in merged:
            by_source.pop(source_key(merged[existing_id]), None)
        merged[existing_id] = {**entry, 'id': existing_id}
        by_source[key] = existing_id
    if merged == {entry['id']: entry for entry in archive['entries']}:
        return archive
    result = {**archive, 'updated_on': date.today().isoformat(),
              'entries': sorted(merged.values(), key=lambda entry: (entry['published_on'] or '', entry['id']), reverse=True)}
    validate_archive(result)
    return result


def write_archive(path, archive):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as handle:
            temporary = handle.name
            json.dump(archive, handle, indent=2, ensure_ascii=False, allow_nan=False)
            handle.write('\n')
        os.replace(temporary, path)
    finally:
        if temporary and os.path.exists(temporary):
            os.unlink(temporary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['validate', 'import'])
    parser.add_argument('batch', nargs='?', type=Path, help='JSON array or object with entries')
    parser.add_argument('--archive', type=Path, default=ARCHIVE)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    try:
        archive = validate_archive(json.loads(args.archive.read_text(encoding='utf-8')))
        if args.command == 'validate':
            print(f'Valid archive: {len(archive["entries"])} references')
            return
        require(args.batch is not None, 'import requires a JSON batch file')
        updated = merge(archive, json.loads(args.batch.read_text(encoding='utf-8')))
        if updated == archive:
            print('No changes: all references are already in the archive')
        elif args.dry_run:
            print(f'Valid import: {len(archive["entries"])} → {len(updated["entries"])} references (dry run)')
        else:
            write_archive(args.archive, updated)
            print(f'Archive updated: {len(updated["entries"])} references')
    except (ValueError, OSError, TypeError) as error:
        print(f'Reference import failed: {error}', file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
