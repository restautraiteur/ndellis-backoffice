import { queryOptions } from "@tanstack/react-query";
import { db, run } from "@core/lib/db";

/** Zone de livraison : frais affichés au client, payés au livreur à la réception. */
export type DeliveryZone = {
  id: string;
  name: string;
  fee: number;
  active: boolean;
  sort_order: number;
};

export const deliveryZonesAdminQuery = () =>
  queryOptions({
    queryKey: ["delivery_zones", "admin"],
    queryFn: () =>
      run<DeliveryZone[]>(
        db
          .from("delivery_zones")
          .select("id, name, fee, active, sort_order")
          .order("sort_order")
          .order("fee")
          .order("name"),
      ),
  });

/** Entreprise livrée : le client choisit son logo au panier au lieu de taper son adresse. */
export type DeliveryCompany = {
  id: string;
  name: string;
  logo_url: string | null;
  address: string;
  fee: number;
  active: boolean;
};

export const deliveryCompaniesAdminQuery = () =>
  queryOptions({
    queryKey: ["delivery_companies", "admin"],
    queryFn: () =>
      run<DeliveryCompany[]>(
        db
          .from("delivery_companies")
          .select("id, name, logo_url, address, fee, active")
          .order("sort_order")
          .order("name"),
      ),
  });
