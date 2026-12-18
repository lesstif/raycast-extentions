// URL construction stays independent of Raycast so it can be tested with Node.
export interface MapService {
  id: string;
  name: string;
  description: string;
  homeUrl: string;
  searchPrefix: string;
}

export const mapServices: readonly MapService[] = [
  {
    id: "naver",
    name: "Naver Map",
    description: "네이버 지도 · 장소, 주소, 길찾기",
    homeUrl: "https://map.naver.com/",
    searchPrefix: "https://map.naver.com/p/search/",
  },
  {
    id: "google",
    name: "Google Maps",
    description: "Places, addresses and directions worldwide",
    homeUrl: "https://www.google.com/maps",
    searchPrefix: "https://www.google.com/maps/search/?api=1&query=",
  },
  {
    id: "kakao",
    name: "Kakao Map",
    description: "카카오맵 · 장소, 주소, 길찾기",
    homeUrl: "https://map.kakao.com/",
    searchPrefix: "https://map.kakao.com/?q=",
  },
];

/** Search URL for a place or address. Empty input opens the map itself. */
export function mapUrl(service: MapService, searchText: string | undefined): string {
  const query = (searchText ?? "").trim();
  return query ? service.searchPrefix + encodeURIComponent(query) : service.homeUrl;
}
