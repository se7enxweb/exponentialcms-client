// One client per siteaccess, error messages in the visitor's language, extra headers, and with() for a variant.
import assert from 'node:assert/strict';
import { createClient, gql } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    Where: (request) => ({
      data: { siteaccess: { name: request.headers.get('X-Siteaccess') ?? 'site', languages: request.headers.get('X-Siteaccess') === 'ger' ? ['ger-DE'] : ['eng-US'] } },
    }),
    Article: (request) => ({
      data: { node: { name: request.variables?.['language'] === 'ger-DE' ? 'Zehn Minuten Mobilität' : 'Ten minutes of mobility', language: request.variables?.['language'] ?? 'eng-US' } },
    }),
  },
});

const english = createClient({
  url: 'https://demo.example.com',
  siteaccess: 'site',
  acceptLanguage: 'en-US',
  headers: { 'X-Front-End': 'docs-example' },
  fetch: site.fetch,
});
// The same client for the German siteaccess: every other option stays.
const german = english.with({ siteaccess: 'ger', acceptLanguage: 'de-DE,de;q=0.9' });

const Where = gql<{ siteaccess: { name: string; languages: string[] } }>`query Where { siteaccess { name languages } }`;
const a = await english.request(Where);
const b = await german.request(Where);
show(a.siteaccess, b.siteaccess);
assert.deepEqual(a.siteaccess, { name: 'site', languages: ['eng-US'] });
assert.deepEqual(b.siteaccess, { name: 'ger', languages: ['ger-DE'] });

// Content languages are a query argument, not a header:
const Article = gql<{ node: { name: string; language: string } | null }, { language: string }>`
  query Article($language: String) { node(urlAlias: "fitness/ten-minutes-of-mobility", language: $language) { name language } }
`;
const de = await english.request(Article, { language: 'ger-DE' });
show(de.node);
assert.equal(de.node?.language, 'ger-DE');

const sent = site.requests[1]?.headers;
assert.equal(sent?.get('Accept-Language'), 'de-DE,de;q=0.9');
assert.equal(sent?.get('X-Front-End'), 'docs-example');
assert.equal(english.endpoint, 'https://demo.example.com/api/graphql');
