# Stockroom performance

Loading 100 orders previously fetched items once per order. The loader now reads the page first, then fetches just those orders’ lines in one query, keeping empty orders and SKU order intact. The query count fell from 101 to 2 and the median time for a signed-in local request fell from 14.29 to 7.67 ms across 25 samples per version.

The next five rounds covered writes. The app validates SKUs together, inserts the order lines together, and takes product locks in SKU order before applying picks. A health check reads at most one product instead of loading the full catalog.

| Local HTTP operation, 31 samples per version | Before | After |
|---|---:|---:|
| Create a 30-item order | 9.19 ms | 6.78 ms |
| Pick the 30 items | 10.91 ms | 8.56 ms |
| Load the order | 5.85 ms | 5.82 ms |
| Retry the create request | 4.79 ms | 5.31 ms |
| Health check with 5,050 products | 11.51 ms | 3.34 ms |

The retry took longer in this run. The public demo uses browser data, so these server timings apply to the Spring Boot and PostgreSQL app. The 16 integration tests include concurrent picks, retries, shortages, invalid products and version checks. The health check also passed with an empty catalog.

Timings are local medians on Windows with fixed sample inputs. Each comparison uses its own baseline. Results depend on hardware and workload.
