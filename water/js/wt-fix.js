/* Six Star Water: list fix. LOAD RIGHT AFTER ../js/core/api.js and BEFORE wt-app.js.
   The backend returns every list as { items, total, page, limit, pages }.
   Several water pages read data.products / data.materials and fall back to [] when that key is missing,
   so a product or material you just saved was in the database but the screen showed an empty list ("it disappears").
   This shim adds the key the page expects (products, materials, sales, expenses, customers ...) pointing at the same items array. */
(function () {
  const A = window.Api; if (!A || A._wtListFix) return; A._wtListFix = true;
  const KEY = { products: 'products', materials: 'materials', sales: 'sales', expenses: 'expenses', customers: 'customers', 'material-purchases': 'purchases', 'material-categories': 'categories', tanks: 'tanks', 'refill-sizes': 'sizes', suppliers: 'suppliers' };
  const get = A.get;
  A.get = function (path, query, opts) {
    return get.call(A, path, query, opts).then((r) => {
      try {
        const d = r && r.data, m = /^\/(?:water\/)?([a-z-]+)\/?$/.exec(String(path).split('?')[0]);
        if (d && !Array.isArray(d) && Array.isArray(d.items) && m && KEY[m[1]] && d[KEY[m[1]]] === undefined) d[KEY[m[1]]] = d.items;
      } catch (e) { /* never break a request */ }
      return r;
    });
  };
})();
