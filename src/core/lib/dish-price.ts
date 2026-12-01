/** Un plat se vend entre 1 000 et 9 999 F (4 chiffres) : évite les fautes de frappe (20 F, 300 F, 30 000 F…). */
export const DISH_PRICE_MIN = 1000;
export const DISH_PRICE_MAX = 9999;

export const DISH_PRICE_MESSAGE =
  "Prix incorrect : le prix d'un plat a 4 chiffres (de 1 000 à 9 999 FCFA).";

export function dishPriceOk(price: number) {
  return Number.isInteger(price) && price >= DISH_PRICE_MIN && price <= DISH_PRICE_MAX;
}
