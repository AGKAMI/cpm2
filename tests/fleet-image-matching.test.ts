import { describe, it } from "node:test";
import assert from "node:assert/strict";

const {
  extractFleetVehicleBrand,
  fleetImageAnchorTerms,
  fleetImageDisplayUrl,
  safeFleetVehicleLabel,
  isFleetPhotoLookup,
  isFleetPhotoSearchContinuation,
  isFleetPhotoLookupIntent,
  matchFleetImageDescriptions,
  topFleetPhotoMatches,
} = await import("../src/lib/fleet-image-matching.ts");
const { askFleetLedgerQuestion, safeFleetImageDescription } = await import("../src/lib/fleet-image-analysis.ts");

const images = [
  {
    imageId: 1, accountId: 40, accountLabel: "demon@example.test", game: "cpm1",
    vehicleName: "Dodge Challenger SRT Demon (black)",
    description: "Black two-door Dodge Challenger SRT Demon with a red Demon logo on the bonnet, carbon-fibre hood, silver wheels, large rear spoiler and visible registration plate.",
    designNotes: "SRT Demon; black paint; red hood logo; silver rims; rear wing; custom plate.", confidence: 0.95, imageUrl: "",
  },
  {
    imageId: 2, accountId: 41, accountLabel: "redcar@example.test", game: "cpm2",
    vehicleName: "Dodge Challenger SRT Demon (red)",
    description: "Red Dodge Challenger SRT Demon with a white side stripe and silver wheels.",
    designNotes: "Red body; white stripe; silver rims.", confidence: 0.88, imageUrl: "",
  },
  {
    imageId: 3, accountId: 42, accountLabel: "yellowcar@example.test", game: "cpm1",
    vehicleName: "Dodge Challenger R/T (yellow)",
    description: "Yellow Dodge Challenger coupe with black wheels and an R/T badge.",
    designNotes: "Yellow paint; black wheels; R/T badge.", confidence: 0.9, imageUrl: "",
  },
  {
    imageId: 4, accountId: 43, accountLabel: "golf@example.test", game: "cpm1",
    vehicleName: "Volkswagen Golf Mk7 VR6 (blue-grey)",
    description: "Blue-grey Volkswagen Golf Mk7 hatchback with a roof cargo box, lowered stance, silver multi-spoke wheels and a VR6 badge.",
    designNotes: "Blue grey paint; roof box; lowered; silver rims; VR6.", confidence: 0.92, imageUrl: "",
  },
  {
    imageId: 5, accountId: 44, accountLabel: "bmw@example.test", game: "cpm2",
    vehicleName: "BMW M5 Competition (black)",
    description: "Black BMW M5 Competition sedan with a trunk lip spoiler and quad exhaust.",
    designNotes: "Black paint; trunk spoiler; quad exhaust.", confidence: 0.93, imageUrl: "",
  },
  {
    imageId: 6, accountId: 45, accountLabel: "redhair@example.test", game: "cpm1",
    vehicleName: "Red sedan with driver avatar",
    description: "A red sedan is parked in the garage. A red-haired game character is visible in the driver's seat.",
    designNotes: "Red body; avatar has red hair.", confidence: 0.7, imageUrl: "",
  },
  {
    imageId: 7, accountId: 46, accountLabel: "chrysler@example.test", game: "cpm1",
    vehicleName: "Chrysler 300C sedan (black)",
    description: "Black four-door Chrysler 300C with a long bonnet and a prominent chrome accent strip. Parked on a yellow and black checkered surface.",
    designNotes: "Black paint; four doors; chrome strip on bonnet; stock appearance.", confidence: 0.85, imageUrl: "",
  },
] as const;

const queryCases: Array<{ name: string; query: string; expected: number[] }> = [
  { name: "1 exact keyword", query: "demon", expected: [1, 2] },
  { name: "2 all uppercase", query: "DEMON", expected: [1, 2] },
  { name: "3 mixed case", query: "DeMoN", expected: [1, 2] },
  { name: "4 punctuation around a keyword", query: "...demon!!!", expected: [1, 2] },
  { name: "5 leading and trailing whitespace", query: "  demon  ", expected: [1, 2] },
  { name: "6 repeated whitespace", query: "the   one   with   the   demon", expected: [1, 2] },
  { name: "7 diacritics", query: "demón", expected: [1, 2] },
  { name: "8 plural form", query: "demons", expected: [1, 2] },
  { name: "9 one-character typo", query: "demom", expected: [1, 2] },
  { name: "10 does not match a longer different word", query: "demonic", expected: [] },
  { name: "11 does not match a longer suffix", query: "demonology", expected: [] },
  { name: "12 rejects a two-edit typo", query: "daimon", expected: [] },
  { name: "13 make plus model", query: "Dodge Demon", expected: [1, 2] },
  { name: "14 badge plus model", query: "SRT Demon", expected: [1, 2] },
  { name: "15 color narrows the model", query: "red demon", expected: [2] },
  { name: "16 black narrows the model", query: "black demon", expected: [1] },
  { name: "17 explicit negation excludes black", query: "not black demon", expected: [2] },
  { name: "18 stop words after negation do not cancel it", query: "not the black demon", expected: [2] },
  { name: "19 negative-only query has no fabricated positive result", query: "without black", expected: [] },
  { name: "20 exclude a model term", query: "without the demon", expected: [] },
  { name: "21 negated model term does not become a positive hit", query: "not with demon", expected: [] },
  { name: "22 short follow-up with one-with phrasing", query: "one with demon", expected: [1, 2] },
  { name: "23 natural follow-up phrasing", query: "I want the one with the demon", expected: [1, 2] },
  { name: "24 trims competing Challenger trims", query: "Dodge Challenger R/T", expected: [3] },
  { name: "25 make and model can return several trims", query: "Dodge Challenger", expected: [1, 2, 3] },
  { name: "26 make-only query", query: "Chrysler", expected: [7] },
  { name: "27 exact Chrysler model", query: "CHRYSLER 300C", expected: [7] },
  { name: "28 spaced BMW model number", query: "M 5", expected: [5] },
  { name: "29 exact BMW model number", query: "M5", expected: [5] },
  { name: "30 make name", query: "BMW", expected: [5] },
  { name: "31 VW abbreviation", query: "VW", expected: [4] },
  { name: "31a plural VW shorthand", query: "vws", expected: [4] },
  { name: "32 full Volkswagen make", query: "Volkswagen", expected: [4] },
  { name: "33 compound paint name", query: "blue grey", expected: [4] },
  { name: "34 US spelling alias", query: "gray", expected: [4] },
  { name: "35 UK spelling", query: "grey", expected: [4] },
  { name: "36 unrelated color", query: "purple", expected: [] },
  { name: "37 search synonyms match saved wheel wording", query: "rims", expected: [1, 2, 3, 4] },
  { name: "38 bonnet and hood synonyms", query: "bonnet logo", expected: [1] },
  { name: "39 trunk and boot synonyms", query: "boot spoiler", expected: [5] },
  { name: "40 emojis do not break word lookup", query: "🚗 demon 🔥", expected: [1, 2] },
];

describe("Fleet saved-description search · 50 edge cases", () => {
  for (const testCase of queryCases) {
    it(testCase.name, () => {
      const hits = topFleetPhotoMatches(matchFleetImageDescriptions(testCase.query, [...images]));
      const ids = hits.map((hit) => hit.record.imageId).sort((a, b) => a - b);
      assert.deepEqual(ids, testCase.expected);
    });
  }

  it("41 ignores filler-only queries", () => {
    assert.deepEqual(matchFleetImageDescriptions("please show me which car", [...images]), []);
  });

  it("42 returns no matches for an empty query", () => {
    assert.deepEqual(matchFleetImageDescriptions("   ", [...images]), []);
  });

  it("43 ranks saved vehicle-name evidence above description-only evidence", () => {
    const hits = matchFleetImageDescriptions("demon", [...images]);
    assert.equal(hits[0]?.record.imageId, 1);
  });

  it("44 breaks exact-score ties deterministically by image ID", () => {
    const duplicate = { ...images[0], imageId: 99, confidence: 0.95 };
    const hits = matchFleetImageDescriptions("demon", [{ ...duplicate }, { ...images[0] }]);
    assert.deepEqual(hits.map((hit) => hit.record.imageId), [1, 99]);
  });

  it("45 returns only equal-best matches for an ambiguous tie group", () => {
    const hits = matchFleetImageDescriptions("demon", [...images]);
    assert.deepEqual(topFleetPhotoMatches(hits).map((hit) => hit.record.imageId), [1, 2]);
  });

  it("46 routes an indexed-photo follow-up without calling Gemini again", async () => {
    const hits = matchFleetImageDescriptions("one with the demon", [...images]);
    assert.equal(isFleetPhotoLookup("I want the one with the demon", hits), true);
    assert.equal(isFleetPhotoLookup("what is my cash balance for the black Demon", hits), false);

    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("Gemini should not be called for a saved-description hit"); };
    try {
      const result = await askFleetLedgerQuestion("I want the one with the demon", [...images], [
        { accountId: 40, accountLabel: "demon@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
        { accountId: 41, accountLabel: "redcar@example.test", game: "cpm2", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      ]);
      assert.deepEqual(result.imageIds, [1, 2]);
      assert.match(result.answer, /found 2 matching photos/i);
    } finally {
      globalThis.fetch = oldFetch;
    }
  });

  it("47 does not classify a missing text hit as a photo lookup", () => {
    assert.equal(isFleetPhotoLookup("show me the purple car", [],), false);
    assert.equal(isFleetPhotoLookupIntent("VW"), true);
    assert.equal(isFleetPhotoLookupIntent("vws"), true);
    assert.equal(isFleetPhotoLookupIntent("show me the purple car"), true);
    assert.equal(isFleetPhotoLookupIntent("Which account has my red leather handbag?"), true);
  });

  it("48 routes internal UUID image paths through the durable account image API", () => {
    assert.equal(
      fleetImageDisplayUrl(82, "/uploads/fleet/1fe422a3-d9bf-47b8-98ba-79d33ae13967.png"),
      "/api/accounts/82/images/1fe422a3-d9bf-47b8-98ba-79d33ae13967.png",
    );
  });

  it("49 rejects unsafe protocol-relative and script URLs", () => {
    assert.equal(fleetImageDisplayUrl(82, "//evil.example/image.png"), "");
    assert.equal(fleetImageDisplayUrl(82, "javascript:alert(1)"), "");
    assert.equal(fleetImageDisplayUrl(82, "data:image/png;base64,abc"), "");
  });

  it("50 keeps valid external HTTPS URLs for legacy images", () => {
    assert.equal(fleetImageDisplayUrl(82, "https://images.example.test/car.jpg"), "https://images.example.test/car.jpg");
  });

  it("labels a brand without guessing a model and honors a catalog selection", () => {
    assert.equal(extractFleetVehicleBrand("A silver Mercedes-Benz badge beside the tail light"), "Mercedes-Benz");
    assert.equal(safeFleetVehicleLabel({
      brandName: "Mercedes-Benz", modelName: "S-Class", modelConfidence: 0.54,
      modelEvidence: "unclear", subjectType: "vehicle", fallbackName: "Mercedes-Benz S-Class",
    }), "Mercedes-Benz · model unconfirmed");
    assert.equal(safeFleetVehicleLabel({
      brandName: "Mercedes-Benz", modelName: "", modelConfidence: null,
      modelEvidence: "make_badge_only", subjectType: "vehicle", fallbackName: "Mercedes-Benz vehicle",
      selectedModel: "MERCEDES-BENZ 280SL",
    }), "MERCEDES-BENZ 280SL");
  });

  it("removes guessed Volkswagen models from badge-only descriptions", () => {
    const badgeOnly = safeFleetImageDescription({
      description: "Close-up of a black Volkswagen grille, likely a Golf Mk7 based on the chrome bars, with a central VW emblem.",
      brandName: "Volkswagen",
      fallbackName: "VOLKSWAGEN GOLF MK7",
      modelName: "Golf Mk7",
      modelConfidence: 0.99,
      modelEvidence: "readable_badge",
      subjectType: "vehicle",
    });
    assert.match(badgeOnly, /Volkswagen/i);
    assert.match(badgeOnly, /VW emblem/i);
    assert.match(badgeOnly, /model unconfirmed/i);
    assert.doesNotMatch(badgeOnly, /\bGolf\b|\bMK7\b/i);

    const badgeText = safeFleetImageDescription({
      description: "A black Volkswagen with a readable GTI badge on the tailgate, likely a Golf GTI.",
      brandName: "Volkswagen",
      fallbackName: "VOLKSWAGEN GOLF GTI",
      modelEvidence: "make_badge_only",
      subjectType: "vehicle",
    });
    assert.match(badgeText, /readable GTI badge/i);
    assert.doesNotMatch(badgeText, /likely a Golf GTI/i);

    const generation = safeFleetImageDescription({
      description: "A Volkswagen hatchback, likely a Mk7 generation, shown from the front.",
      brandName: "Volkswagen",
      fallbackName: "VOLKSWAGEN GOLF MK7",
      modelEvidence: "make_badge_only",
      subjectType: "vehicle",
    });
    assert.doesNotMatch(generation, /likely|generation|Mk7/i);

    const fullBody = safeFleetImageDescription({
      description: "Full-body side view of a Volkswagen Golf Mk7 with distinctive hatchback proportions.",
      brandName: "Volkswagen",
      fallbackName: "VOLKSWAGEN GOLF MK7",
      modelName: "Golf Mk7",
      modelConfidence: 0.97,
      modelEvidence: "distinctive_full_body",
      subjectType: "vehicle",
    });
    assert.match(fullBody, /Golf Mk7/);
  });

  it("returns every matching brand photo in one result set", async () => {
    const brandPhotos = Array.from({ length: 24 }, (_, index) => ({
      imageId: 1000 + index, accountId: 200 + index, accountLabel: `owner${index}@example.test`, game: "cpm2",
      vehicleName: `Mercedes-Benz · model unconfirmed`,
      description: "A vehicle with a visible Mercedes-Benz badge.", designNotes: "", confidence: 0.9, imageUrl: "",
    }));
    const result = await askFleetLedgerQuestion("Mercedes-Benz", brandPhotos, brandPhotos.map((photo) => ({
      accountId: photo.accountId, accountLabel: photo.accountLabel, game: photo.game,
      cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false,
    })));
    assert.equal(result.imageIds.length, brandPhotos.length);
    assert.deepEqual(new Set(result.imageIds), new Set(brandPhotos.map((photo) => photo.imageId)));
  });

  it("finds every VW photo and restricts results to the selected CPM game", async () => {
    const vwPhotos = Array.from({ length: 9 }, (_, index) => ({
      imageId: 3000 + index,
      accountId: 400 + index,
      accountLabel: `vw${index}@example.test`,
      game: index < 4 ? "cpm1" : "cpm2",
      vehicleName: "Volkswagen · model unconfirmed",
      description: "Volkswagen vehicle; model unconfirmed.",
      designNotes: "",
      confidence: 0.8,
      imageUrl: "",
    }));
    const accounts = vwPhotos.map((photo) => ({
      accountId: photo.accountId, accountLabel: photo.accountLabel, game: photo.game,
      cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false,
    }));

    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("VW photo search should use saved descriptions, not Gemini selection"); };
    try {
      const cpm1 = await askFleetLedgerQuestion("I'm looking for vws", vwPhotos, accounts, [], [], "cpm1");
      assert.deepEqual(cpm1.imageIds, [3000, 3001, 3002, 3003]);
      assert.deepEqual(cpm1.accountIds, [400, 401, 402, 403]);

      const allGames = await askFleetLedgerQuestion("I'm looking for vws", vwPhotos, accounts);
      assert.equal(allGames.imageIds.length, vwPhotos.length);
      assert.deepEqual(new Set(allGames.imageIds), new Set(vwPhotos.map((photo) => photo.imageId)));
    } finally {
      globalThis.fetch = oldFetch;
    }
  });

  it("does not return make-only cars as matches for comma-separated model requests", async () => {
    const records = [
      { imageId: 610, accountId: 710, accountLabel: "ford@example.test", game: "cpm1", vehicleName: "Ford · model unconfirmed", description: "Ford vehicle; model unconfirmed.", designNotes: "", confidence: 0.8, imageUrl: "" },
      { imageId: 611, accountId: 711, accountLabel: "chevy@example.test", game: "cpm1", vehicleName: "Chevrolet · model unconfirmed", description: "Chevrolet vehicle; model unconfirmed.", designNotes: "", confidence: 0.8, imageUrl: "" },
      { imageId: 612, accountId: 712, accountLabel: "toyota@example.test", game: "cpm1", vehicleName: "Toyota · model unconfirmed", description: "Toyota vehicle; model unconfirmed.", designNotes: "", confidence: 0.8, imageUrl: "" },
      { imageId: 613, accountId: 713, accountLabel: "bmw@example.test", game: "cpm1", vehicleName: "BMW · model unconfirmed", description: "BMW vehicle; model unconfirmed.", designNotes: "", confidence: 0.8, imageUrl: "" },
    ];
    const accounts = records.map((record) => ({
      accountId: record.accountId, accountLabel: record.accountLabel, game: record.game,
      cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false,
    }));
    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("Multi-vehicle photo lookup must not ask Gemini to pick arbitrary images"); };
    try {
      const result = await askFleetLedgerQuestion(
        "Looking for muatang GTD/darkhorse, chevrolet ZL1, ford FOCUS, toyota YARIS",
        records,
        accounts,
      );
      assert.deepEqual(result.imageIds, []);
      assert.deepEqual(result.accountIds, []);
      assert.match(result.answer, /didn't include make-only guesses or unrelated cars/i);
    } finally {
      globalThis.fetch = oldFetch;
    }
  });

  it("finds multi-vehicle model matches separately and treats slash names as alternatives", async () => {
    const records = [
      { imageId: 620, accountId: 720, accountLabel: "mustang@example.test", game: "cpm1", vehicleName: "Ford Mustang GTD", description: "Ford Mustang GTD coupe.", designNotes: "", confidence: 0.95, imageUrl: "" },
      { imageId: 621, accountId: 721, accountLabel: "chevrolet@example.test", game: "cpm1", vehicleName: "Chevrolet Camaro ZL1", description: "Chevrolet Camaro ZL1.", designNotes: "", confidence: 0.95, imageUrl: "" },
      { imageId: 622, accountId: 722, accountLabel: "focus@example.test", game: "cpm1", vehicleName: "Ford Focus", description: "Ford Focus hatchback.", designNotes: "", confidence: 0.95, imageUrl: "" },
      { imageId: 623, accountId: 723, accountLabel: "yaris@example.test", game: "cpm1", vehicleName: "Toyota Yaris", description: "Toyota Yaris hatchback.", designNotes: "", confidence: 0.95, imageUrl: "" },
      { imageId: 624, accountId: 724, accountLabel: "other@example.test", game: "cpm1", vehicleName: "Ford · model unconfirmed", description: "Ford vehicle; model unconfirmed.", designNotes: "", confidence: 0.95, imageUrl: "" },
    ];
    const accounts = records.map((record) => ({
      accountId: record.accountId, accountLabel: record.accountLabel, game: record.game,
      cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false,
    }));
    const result = await askFleetLedgerQuestion(
      "Looking for muatang GTD/darkhorse, chevrolet ZL1, ford FOCUS, toyota YARIS",
      records,
      accounts,
    );
    assert.deepEqual(result.imageIds, [620, 621, 622, 623]);
    assert.deepEqual(result.accountIds, [720, 721, 722, 723]);
    assert.equal(result.partialImageIds, undefined);
    assert.match(result.answer, /exact indexed photo matches for all 4/i);
  });

  it("51 refuses a Chrysler/Mopar partial hit when the query also requires a Demon", async () => {
    const query = "I'm looking for the Chrysler with a demon mopar";
    const wrongPartial = { ...images[6] };
    const rightMatch = {
      imageId: 8, accountId: 47, accountLabel: "demonmopar@example.test", game: "cpm1",
      vehicleName: "Chrysler 300C with Demon Mopar decal",
      description: "Black Chrysler 300C with a red Demon Mopar decal across the hood and front doors.",
      designNotes: "Chrysler 300C; Demon Mopar graphic; red hood decal.", confidence: 0.9, imageUrl: "",
    };

    assert.deepEqual(matchFleetImageDescriptions(query, [wrongPartial], 8, true), []);
    assert.deepEqual(matchFleetImageDescriptions(query, [rightMatch], 8, true).map((hit) => hit.record.imageId), [8]);

    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("This explicit photo lookup should not call Gemini"); };
    try {
      const wrongResult = await askFleetLedgerQuestion(query, [wrongPartial], [
        { accountId: 46, accountLabel: "chrysler@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      ]);
      assert.deepEqual(wrongResult.imageIds, []);
      assert.match(wrongResult.answer, /couldn't find an indexed photo/i);

      const rightResult = await askFleetLedgerQuestion(query, [rightMatch], [
        { accountId: 47, accountLabel: "demonmopar@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      ]);
      assert.deepEqual(rightResult.imageIds, [8]);
    } finally {
      globalThis.fetch = oldFetch;
    }
  });


  it("52 treats generic word 'design' as filler so Chrysler 300C Demon searches can match", async () => {
    const item = {
      imageId: 88, accountId: 49, accountLabel: "garage@example.test", game: "cpm1",
      vehicleName: "Chrysler 300C with Demon Mopar decal",
      description: "Black Chrysler 300C sedan with a red Demon Mopar decal on the doors.",
      designNotes: "Black body; red Demon Mopar graphic.", confidence: 0.9, imageUrl: "/api/accounts/49/images/300c.jpg",
    };
    const query = "The Chrysler 300C with a demon design";
    const result = await askFleetLedgerQuestion(query, [item], [
      { accountId: 49, accountLabel: "garage@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
    ]);
    assert.deepEqual(result.imageIds, [88]);
    assert.deepEqual(result.partialImageIds, undefined);
  });

  it("53 returns inline previews for useful near-matches and marks them uncertain", async () => {
    const item = {
      imageId: 89, accountId: 50, accountLabel: "mopar@example.test", game: "cpm1",
      vehicleName: "Chrysler 300C with a red Demon graphic",
      description: "Black Chrysler 300C sedan with a large red Demon decal on the hood and doors.",
      designNotes: "Demon graphic; black body; red decal.", confidence: 0.92, imageUrl: "/api/accounts/50/images/300c.jpg",
    };
    const result = await askFleetLedgerQuestion("Find the Demon Mopar 300C", [item], [
      { accountId: 50, accountLabel: "mopar@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
    ]);
    assert.deepEqual(result.imageIds, [89]);
    assert.deepEqual(result.partialImageIds, [89]);
    assert.deepEqual(result.accountIds, [50]);
    assert.match(result.answer, /couldn't confirm every detail/i);
  });

  it("56 keeps vehicle brand and trim anchors in uncertain results", async () => {
    const query = "Looking for a Mercedes HD badge";
    const candidates = [
      { imageId: 301, accountId: 51, accountLabel: "benz@example.test", game: "cpm1", vehicleName: "Mercedes-Benz S-Class", description: "Tight close-up crop of a Mercedes-Benz emblem on the black sedan rear quarter beside a cyan tail light.", designNotes: "Close-up Mercedes-Benz emblem.", confidence: 0.94, imageUrl: "" },
      { imageId: 302, accountId: 52, accountLabel: "gmc@example.test", game: "cpm1", vehicleName: "GMC Sierra HD Denali", description: "Blue pickup with a visible DENALI HD badge and black wheels.", designNotes: "HD badge on front fender.", confidence: 0.93, imageUrl: "" },
    ];
    assert.deepEqual(fleetImageAnchorTerms(query), ["mercede", "hd"]);
    const result = await askFleetLedgerQuestion(query, candidates, [
      { accountId: 51, accountLabel: "benz@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      { accountId: 52, accountLabel: "gmc@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
    ]);
    assert.deepEqual(result.imageIds, []);
    assert.match(result.answer, /couldn't find an indexed photo/i);
  });

  it("57 finds badges described as emblems or logos without crossing into another make", async () => {
    const candidates = [
      { imageId: 311, accountId: 61, accountLabel: "benz1@example.test", game: "cpm1", vehicleName: "Mercedes-Benz S-Class", description: "Tight close-up crop of a Mercedes-Benz emblem on the black sedan rear quarter beside a cyan tail light.", designNotes: "Close-up Mercedes-Benz emblem.", confidence: 0.94, imageUrl: "" },
      { imageId: 312, accountId: 62, accountLabel: "benz2@example.test", game: "cpm1", vehicleName: "Mercedes-AMG GT", description: "Tight close-up detail of the large three-pointed-star Mercedes logo on the grille.", designNotes: "Mercedes logo close-up.", confidence: 0.93, imageUrl: "" },
      { imageId: 313, accountId: 63, accountLabel: "gmc@example.test", game: "cpm1", vehicleName: "GMC Sierra HD Denali", description: "Blue pickup with a visible DENALI HD badge.", designNotes: "HD badge on front fender.", confidence: 0.93, imageUrl: "" },
    ];
    const accounts = candidates.map(({ accountId, accountLabel, game }) => ({ accountId, accountLabel, game, cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false }));
    const result = await askFleetLedgerQuestion("Find all Mercedes badges", candidates, accounts);
    assert.deepEqual(result.imageIds, [311, 312]);
    assert.deepEqual(result.accountIds, [61, 62]);
    const next = await askFleetLedgerQuestion("Find all Mercedes badges", candidates, accounts, [], [311]);
    assert.deepEqual(next.imageIds, [312]);
  });

  it("60 returns only explicitly indexed VW badge close-ups, never full-car photos", async () => {
    const candidates = [
      { imageId: 601, accountId: 71, accountLabel: "vw-close@example.test", game: "cpm1", vehicleName: "Volkswagen emblem close-up", description: "Tight close-up crop of a Volkswagen VW badge emblem against black grille texture; no full car visible.", designNotes: "Close-up VW roundel badge.", confidence: 0.9, imageUrl: "/api/accounts/71/images/vw-badge.jpg" },
      { imageId: 602, accountId: 72, accountLabel: "vw-car@example.test", game: "cpm2", vehicleName: "Volkswagen Golf · model unconfirmed", description: "Full-body side profile of a blue VW Golf hatchback with the VW badge visible on its grille.", designNotes: "Full car photo; blue body; VW grille badge.", confidence: 0.95, imageUrl: "/api/accounts/72/images/vw-golf.jpg" },
      { imageId: 603, accountId: 73, accountLabel: "vw-wide@example.test", game: "cpm1", vehicleName: "Volkswagen in garage", description: "Wide shot of a Volkswagen parked in a garage, showing the entire vehicle and front badge.", designNotes: "Whole car; front badge visible.", confidence: 0.88, imageUrl: "/api/accounts/73/images/vw-wide.jpg" },
      { imageId: 604, accountId: 74, accountLabel: "bmw@example.test", game: "cpm2", vehicleName: "BMW badge close-up", description: "Macro close-up of a BMW roundel emblem.", designNotes: "BMW logo detail.", confidence: 0.9, imageUrl: "/api/accounts/74/images/bmw.jpg" },
    ];
    const accounts = candidates.map(({ accountId, accountLabel, game }) => ({ accountId, accountLabel, game, cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false }));
    const result = await askFleetLedgerQuestion("Show me VW badges", candidates, accounts);
    assert.deepEqual(result.imageIds, [601]);
    assert.deepEqual(result.partialImageIds, undefined);
    assert.deepEqual(result.accountIds, [71]);
    assert.match(result.answer, /found 1 matching photo/i);
  });

  it("58 returns every exact make-level photo in the first response", async () => {
    const candidates = Array.from({ length: 10 }, (_, index) => ({
      imageId: 500 + index,
      accountId: 70 + index,
      accountLabel: `owner${index}@example.test`,
      game: "cpm1",
      vehicleName: `Mercedes-Benz custom build ${index + 1}`,
      description: "Mercedes-Benz vehicle photo from the account garage.",
      designNotes: "Mercedes-Benz.",
      confidence: 0.9,
      imageUrl: "",
    }));
    const accounts = candidates.map(({ accountId, accountLabel, game }) => ({ accountId, accountLabel, game, cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false }));
    const firstResponse = await askFleetLedgerQuestion("Mercedes", candidates, accounts);
    assert.deepEqual(firstResponse.imageIds, candidates.map(({ imageId }) => imageId));
    assert.equal(firstResponse.hasMore, false);
  });

  it("59 understands rejection and next-result follow-ups and never repeats excluded photos", async () => {
    assert.equal(isFleetPhotoSearchContinuation("...."), true);
    assert.equal(isFleetPhotoSearchContinuation("Nope"), true);
    assert.equal(isFleetPhotoSearchContinuation("Nah the last one ain't even a Mercedes"), true);
    assert.equal(isFleetPhotoSearchContinuation("Another one"), true);
    assert.equal(isFleetPhotoSearchContinuation("Find another Mercedes"), false);

    const candidate = { ...images[5], imageId: 401, vehicleName: "Mercedes-Benz emblem close-up", description: "A Mercedes-Benz badge on a silver trunk lid." };
    const accounts = [{ accountId: candidate.accountId, accountLabel: candidate.accountLabel, game: candidate.game, cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false }];
    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("A continuation must stay grounded in indexed photos"); };
    try {
      const bareFollowUp = await askFleetLedgerQuestion("Nope", [candidate], accounts);
      assert.deepEqual(bareFollowUp.imageIds, []);
      assert.match(bareFollowUp.answer, /tell me what item/i);
      const result = await askFleetLedgerQuestion("Find all Mercedes badges", [candidate], accounts, [], [candidate.imageId]);
      assert.deepEqual(result.imageIds, []);
      assert.match(result.answer, /couldn't find another photo/i);
    } finally {
      globalThis.fetch = oldFetch;
    }
  });

  it("54 searches non-vehicle items across all accounts and returns inline-image candidates", async () => {
    const items = [
      { imageId: 80, accountId: 81, accountLabel: "one@example.test", game: "cpm1", vehicleName: "Brown leather handbag", description: "Small brown leather handbag with a gold clasp and shoulder strap.", designNotes: "Brown leather; gold clasp.", confidence: 0.91, imageUrl: "/api/accounts/81/images/bag1.jpg" },
      { imageId: 81, accountId: 82, accountLabel: "two@example.test", game: "cpm2", vehicleName: "Tan leather satchel", description: "Tan leather shoulder bag with a brass clasp.", designNotes: "Leather satchel; brass clasp.", confidence: 0.89, imageUrl: "/api/accounts/82/images/bag2.jpg" },
    ];
    const hits = matchFleetImageDescriptions("find my leather bag", items);
    assert.deepEqual(topFleetPhotoMatches(hits, 8, true).map((hit) => hit.record.accountId).sort(), [81, 82]);
    assert.deepEqual(matchFleetImageDescriptions("Which account has my leather handbag?", items, 8, true).map((hit) => hit.record.imageId).sort(), [80, 81]);
    const result = await askFleetLedgerQuestion("find my leather bag", items, [
      { accountId: 81, accountLabel: "one@example.test", game: "cpm1", cash: 0, coins: 0, cars: 0, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      { accountId: 82, accountLabel: "two@example.test", game: "cpm2", cash: 0, coins: 0, cars: 0, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
    ]);
    assert.deepEqual(result.imageIds.sort((a, b) => a - b), [80, 81]);
    assert.deepEqual(result.accountIds.sort((a, b) => a - b), [81, 82]);
  });

  it("55 includes near-best matching photos instead of only exact-score ties", () => {
    const richer = { ...images[0], imageId: 100, accountId: 47, vehicleName: "Black Dodge Challenger SRT Demon", description: "Black Dodge Challenger SRT Demon with red hood logo, silver wheels, and spoiler.", designNotes: "Demon; black; red hood logo; silver wheels; spoiler." };
    const lowerRank = { ...images[1], imageId: 101, vehicleName: "Demon", description: "Black Dodge Challenger SRT Demon with a white side stripe." };
    const hits = matchFleetImageDescriptions("black Demon", [lowerRank, richer]);
    assert.deepEqual(topFleetPhotoMatches(hits, 8, true).map((hit) => hit.record.imageId), [100, 101]);
  });

  it("52 explicit photo searches with zero hits return a grounded no-match, not a Gemini guess", async () => {
    const question = "I'm looking for the green Lamborghini with a star decal";
    assert.equal(isFleetPhotoLookupIntent(question), true);
    assert.equal(isFleetPhotoLookupIntent("Show my highest cash balance"), false);

    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("A zero-hit photo lookup must not call Gemini"); };
    try {
      const result = await askFleetLedgerQuestion(question, [], [
        { accountId: 1, accountLabel: "owner@example.test", game: "cpm1", cash: 0, coins: 0, cars: 1, baseSlots: 0, extraSlots: 0, notes: "", archived: false },
      ]);
      assert.deepEqual(result.imageIds, []);
      assert.deepEqual(result.accountIds, []);
      assert.match(result.answer, /couldn't find an indexed photo/i);
    } finally {
      globalThis.fetch = oldFetch;
    }
  });
});
