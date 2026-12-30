# Search checklist

The aim: Google finds, crawls and indexes every important public page, and Search Console shows it. Nobody can force Google to index or rank a page. What we control is below.

## For every new or changed public page
1. One page, one question. If an existing page answers it, improve that page instead.
2. Add it to `SLUGS` and `FOOTER` in `src/pages.js`, and to the footer in `renderLanding()` in `public/app.js`. `test/indexing.test.js` fails if one is missed.
3. Write it for that page. No find-and-replace copies: the tests fail when two pages share 20% of their five-word runs (50% between setup guides), or when a page has under 350 words.
4. Say only what is true and checked. Link the source for anything about another company, with the date it was checked.
5. Use a real picture of the product. Label sample conversations as samples. Write alt text that says what it shows.
6. Title up to 60 characters, description 60 to 155, one H1.
7. Run `node --test test/*.test.js`. It also checks addresses, redirects, canonicals, links and dates.
8. After it is live, press Request indexing once in Search Console for a new or rewritten priority page. Pressing it again does nothing.

## Dates
The sitemap date moves only when a page's own words or pictures change. Never set one by hand.

## Every week, in Search Console
- Pages: indexed out of the sitemap total, and the reason for each page that is not.
- Sitemaps: status Success, and the same number of pages as `/sitemap.xml`.
- Performance: clicks and impressions for pages other than the home page.
- Settings, Crawl stats: share of 200, 301 and 404 answers, and response time.

## Every month
Run Screaming Frog on https://2bot2.com and Lighthouse on the home page and two others. Fix any page that is not 200, any chain of redirects, and any page more than three clicks from home.

## What not to do
Bought links, link networks, paid indexing services, Google's Indexing API (it is for job posts and live streams), or treating IndexNow as if Google used it.

## Record
| Date | Change |
| --- | --- |
| 2026-12-29 | beta.61: home page links to all pages again, one address per page, honest dates, five copied pages rewritten, thin pages expanded, 18 product pictures. |
