export type StudioBusiness = { id: string; name: string };
export function workspaceKey(userId: string) {
  return "studio.business.v1:" + userId;
}
export function chooseBusiness(rows: StudioBusiness[], preferred?: string | null) {
  return rows.find((row) => row.id === preferred) || (rows.length === 1 ? rows[0] : undefined);
}
