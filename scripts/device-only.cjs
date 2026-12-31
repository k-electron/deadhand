// On a build with cloud save, a fresh profile is offered "Sign in and play" where Play was. The checks want no account,
// so they press what such a player presses. Where the button is not there (a build without cloud save, or the live site
// before it ships) this does nothing and says false, and the caller presses what it always did.

/** Plain CSS, so that the scripts which look for things by `querySelector` can use it too. */
const DEVICE_ONLY = '.device-only:not(.gone)';

/** `press` is the script's own way of pressing a selector, where it has one; a click otherwise. */
async function deviceOnly(page, press) {
  // Where the question has been put over the title, the one in the question: the title's is behind it.
  const selector = await page.locator('.invite-ask').count() ? `.invite-ask ${DEVICE_ONLY}` : DEVICE_ONLY;
  const button = page.locator(selector);
  if (!await button.count()) return false;
  if (press) await press(selector);
  else await button.first().click();
  return true;
}

/** No check may reach Puter, whatever it presses. */
const noPuter = (context) => context.route(/^https:\/\/([a-z]+\.)?puter\.com\//, (route) => route.abort());

module.exports = { DEVICE_ONLY, deviceOnly, noPuter };
