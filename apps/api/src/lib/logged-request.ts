type Logged = { url?: string; query?: unknown };

/**
 * What the log keeps of a request. The token in the address of a file opens it, and what follows the question mark
 * can be what a person searched for, such as a customer's phone number: of those, only the names are kept.
 */
export function loggedRequest<T extends Logged>(r: T) {
  const [path, search] = (r.url ?? '').split(/\?(.*)/s);
  return { ...r, url: path!.replace(/(\/(?:files|images)\/)[^/?]+/g, '$1[link]'), query: [...new Set(new URLSearchParams(search).keys())] };
}
