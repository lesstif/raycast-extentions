import assert from "node:assert/strict";
import test from "node:test";
import { mapServices, mapUrl } from "../src/modules/maps/maps.ts";

test("offers Naver, Google and Kakao in that order", () => {
  assert.deepEqual(mapServices.map(({ id }) => id), ["naver", "google", "kakao"]);
  assert.equal(new Set(mapServices.map(({ name }) => name)).size, 3);
});

function readQuery(service, input) {
  const url = new URL(mapUrl(service, input));
  assert.equal(url.protocol, "https:");
  assert.equal(url.host, new URL(service.homeUrl).host);
  assert.equal(url.hash, "");
  if (service.id === "naver") {
    const parts = url.pathname.split("/");
    assert.deepEqual(parts.slice(0, 3), ["", "p", "search"]);
    assert.equal(parts.length, 4);
    return decodeURIComponent(parts[3]);
  }
  return url.searchParams.get(service.id === "google" ? "query" : "q");
}

for (const service of mapServices) {
  test(`${service.name}: trims the search text and preserves phrases and reserved characters`, () => {
    for (const input of ["강남역", "  서울시청  ", "판교역 맛집", "Seoul Station", "a/b", "카페?", "A&B #1", "50% 할인", "1+1"]) {
      assert.equal(readQuery(service, input), input.trim());
    }
  });

  test(`${service.name}: empty input opens the map`, () => {
    for (const input of ["", "   ", "\t\n", undefined]) {
      assert.equal(mapUrl(service, input), service.homeUrl);
    }
  });
}

test("uses each service's search URL format", () => {
  const [naver, google, kakao] = mapServices;
  assert.equal(mapUrl(naver, "강남역"), "https://map.naver.com/p/search/%EA%B0%95%EB%82%A8%EC%97%AD");
  assert.equal(mapUrl(google, "a b"), "https://www.google.com/maps/search/?api=1&query=a%20b");
  assert.equal(mapUrl(kakao, "a b"), "https://map.kakao.com/?q=a%20b");
  assert.equal(new URL(mapUrl(google, "a&b")).searchParams.get("api"), "1");
});
