# Going back

**Today:** nothing is live, so going back means undoing the files listed in [the plan](DOMAIN_MIGRATION_PLAN.md). No data has to be restored, because the database was not touched.

**After launch:**

| If this fails | Do this |
|---|---|
| Website | In Vercel, promote the previous deployment |
| API | Start the previous image. Its settings are on the server |
| Sign-in only | Check that `CORS_ORIGINS` is exactly `https://godevsflow.com` and `VITE_API_ORIGIN` is `https://api.godevsflow.com`, then build the website again |
| DNS record | Put the old value back. Use a time to live of 300 seconds during launch, so this works within minutes |
| Certificate | `sudo certbot certificates`, then `sudo certbot renew` |
| Email | Empty `SMTP_HOST`. Messages are then recorded, not sent |
| Phone app | The API address is fixed when the app is built. A wrong one needs a new build, so test the internal build before release |

`godevsflow.in` is no fallback: it was never set up.
