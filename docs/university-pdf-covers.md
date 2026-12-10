# Practice question-paper covers

The paper generator uses locally packaged, print-sized copies of the marks for the 22 Boardly test banks. Twenty come from the configured public Boardly bank logos. The AKU and SAT marks identify those banks where the configured image was missing or unavailable; sources are the [Aga Khan University overview brochure](https://www.aku.edu/about/Documents/OverviewBrochure-Singles.pdf) and [College Board SAT directional signs](https://satsuite.collegeboard.org/media/pdf/sat-directional-signs.pdf). All marks belong to their respective owners. Boardly practice papers are independent, not official examination papers.

The browser fetches only the mark for the selected bank, from Boardly's own static assets. It keeps a text-only cover when the mark is unavailable, or the paper isn't tied to a bank. To add a bank, update the cover lookup and the 22-bank regression fixture, and add an optimized PNG. Other PDF export types do not use these bank-specific covers.
