/* Client-facing option cards from the Outside Concepts Service Reference (ATLAS), 30 Nov 2026.
   Per family and level: name, one-line description, bullets. Family intro shown above the options. */
(function (root) {
  const A = {
    patio: { lead: 'A level, well-built patio sized for how you use the space.', intro: 'Compare slabs, Belgard pavers or natural flagstone, then choose the finish.',
      F: ['Utility slabs', 'A clean, simple terrace for everyday use.', ['Large 24 in concrete slabs', 'Excavated, compacted gravel base and levelled bedding'], 'XP'],
      S: ['Paver patio', 'A classic paved patio in the pattern and colour you choose.', ['Belgard pavers in your choice of style, colour and pattern', 'Compacted base, edge restraints and polymeric joints'], 'XP'],
      P: ['Natural stone patio', 'Hand-fitted flagstone for a patio with real character.', ['San Juan Grey slate or Cowboy Coffee mica flagstone', 'Compacted base, sand-set with polymeric joints'], 'XP'] },
    cleanup: { lead: 'A one-time spring or fall reset of beds, edges and hard surfaces.', intro: 'Each level includes everything in the one before. Priced by the size of the area, with green waste hauling included. Leaves only? Quote a leaf cleanup.',
      F: ['Seasonal tidy', 'Clears the mess so the yard looks cared for.', ['Leaves and debris collected from beds, lawn edges and hard surfaces', 'Surface weeds pulled, walkways and patios blown clean', 'Green waste hauled away'], 'Not included: full bed weeding, cutbacks and shrub shaping.'],
      S: ['Seasonal reset', 'Everything in Tidy, plus the hands-on bed work.', ['Beds fully hand weeded', 'Perennials and ornamental grasses cut back', 'Natural bed edges recut crisp'], 'Not included: shrub shaping, hedges over 6 ft and tree pruning.'],
      P: ['Full reset and finish', 'Everything in Reset, plus the shrubs and finishing detail.', ['Shrubs up to 6 ft trimmed and shaped', 'Spent flowers and damaged growth groomed out', 'Before and after photos of each area'], 'Not included: hedges over 6 ft, tree pruning and new mulch.'] },
    gardencare: { lead: 'Regular garden care on a schedule we agree with you.', intro: 'We check the garden on the first visit. If it needs a reset first, your proposal shows that one-time work separately from the regular visits.',
      F: ['Routine garden care', 'Keeps your beds tidy between visits.', ['Hand weeding and litter pickup', 'Deadheading and light tidying', 'Hard surfaces blown clean'], 'Not included: shrub shaping, hedges, mulch and irrigation work.'],
      S: ['Seasonal garden care', 'Everything in Routine, plus seasonal attention to shrubs and perennials.', ['Light shaping of shrubs as they need it', 'Perennials cut back in season'], 'Not included: hedges over 6 ft, tree pruning, mulch and irrigation work.'],
      P: ['Detailed garden care', 'Everything in Seasonal, plus a detailed finish on your priority beds.', ['Ornamentals groomed in the priority beds', 'Bed edges kept crisp', 'A short plant-health note after each visit'], 'Not included: hedges over 6 ft, tree pruning, mulch and irrigation work.'] },
    beds: { lead: 'Fresh, clean beds with a finished edge and new mulch.', intro: 'Each level includes everything in the one before. Need new plants? Add Shrub & Perennial Planting.',
      F: ['Mulch top-up', 'A fresh surface for beds already in good shape.', ['Litter and surface weeds removed', 'Mulch topped up to the agreed depth around existing plants'], 'Not included: full weeding, edge recutting and soil work.'],
      S: ['Weed, edge and mulch', 'For beds that need real work before the mulch goes down.', ['Beds fully hand weeded and cut back', 'Natural edges recut crisp', 'Mulch to the agreed depth'], 'Not included: soil work, new plants and removing old mulch.'],
      P: ['Full bed renewal', 'For tired beds that need their soil built back up.', ['Everything in Weed, edge and mulch', 'Garden soil worked into thin or low spots', 'Slow-release fertilizer before the mulch'], 'Not included: new plants (add planting) and removing old mulch.'] },
    lawnreno: { lead: 'A thicker, healthier lawn without starting over.', intro: 'We confirm the lawn area, seed and watering plan on site.',
      F: ['Aerate and overseed', 'Opens the soil and adds new grass seed.', ['Core aeration', 'Overseeding with lawn seed'], 'Not included: topdressing, dethatching and watering after seeding.'],
      S: ['Aerate, overseed and topdress', 'Everything in Foundation, plus a soil layer to help the seed take.', ['Core aeration and overseeding', 'Light topdressing over the seeded area'], 'Not included: dethatching and watering after seeding.'],
      P: ['Full lawn renovation', 'Everything in Signature, plus thatch removal first.', ['Dethatching (power raking) to clear old thatch', 'Aeration, overseeding and topdressing'], 'Not included: watering after seeding, grading and drainage repairs.'] },
    irrcare: { lead: 'A season-long irrigation plan, billed per visit.', intro: 'Plans cover one controller and up to six zones.',
      F: ['Seasonal essentials', 'Startup and winterization bookend the watering season.', ['Two visits a year', 'Spring startup and fall winterization'], 'XI'],
      S: ['One summer check', 'Adds an in-season check of the whole system.', ['Three visits a year', 'Startup, a summer check and winterization'], 'XI'],
      P: ['Two seasonal checks', 'Two in-season checks as watering needs change.', ['Four visits a year', 'Startup, two seasonal checks and winterization'], 'XI'] },
    wall: { lead: 'A solid retaining wall built to last.', intro: 'Signature and Premier walls are built the same way; you are choosing the look. Signature is Allan Block AB Collection in Grey, a classic textured face. Premier is Keystone Compac SmoothStone, a smooth, modern finish. Walls over 1.2 m need an engineered design first.',
      F: ['Timber garden ties', 'For a small wall on a suitable site.', ['Timber ties on a prepared base with drainage', 'Up to 0.6 m high and 20 ft long'], 'Not included: walls over 0.6 m, steps and engineering.'],
      S: ['Segmental block wall', 'A proven block wall with a classic textured face.', ['Allan Block AB Collection in Grey', 'Compacted base, drain rock and backfill'], 'Not included: walls over 1.2 m (engineered design needed), steps and lighting.'],
      P: ['Smooth modern wall', 'The same solid build as Signature, in smooth, modern block.', ['Keystone Compac SmoothStone with matching coping', 'Same base, drainage and build as Signature'], 'Not included: walls over 1.2 m (engineered design needed), steps and lighting.'] },
    edging: { lead: 'A clean, lasting line between lawn and garden.', intro: 'We confirm the length and line on site.',
      F: ['Natural recut', 'A crisp, shaped soil line between lawn and bed.', ['Existing edge recut cleanly', 'Cuttings collected and the line tidied'], 'A natural edge needs recutting each season to stay sharp.'],
      S: ['Flexible edging', 'A continuous installed edge that follows your curves.', ['Edging set to the agreed line', 'Staked in place and backfilled'], 'Not included: major root removal and regrading.'],
      P: ['Brick or paver border', 'A masonry border that frames the bed.', ['Belgard pavers in your choice of style and colour', 'Compacted base and edge restraint'], 'Not included: major root removal and regrading.'] },
    pad: { lead: 'A level, solid base for a shed, hot tub or equipment.', intro: 'We confirm the footprint and what will sit on it.',
      F: ['Compacted gravel', 'A practical base for a shed or equipment.', ['Excavated and levelled', 'Compacted gravel to the agreed footprint'], 'Not included: structural footings and the shed or equipment itself.'],
      S: ['Paver finish', 'A hard, finished surface for a utility area.', ['Compacted base and bedding', 'Pavers set with restrained edges'], 'Not included: structural footings and the shed or equipment itself.'] },
  };
  const XI = 'Not included: repairs and parts (quoted when found) and zones beyond six.';
  Object.values(A).forEach(f => ['F', 'S', 'P'].forEach(t => { const c = f[t]; if (c && c[3] === 'XP') c[3] = 'Not included: steps, lighting, drainage changes and major grading.'; if (c && c[3] === 'XI') c[3] = XI; }));
  // single services with their own ATLAS card (used as lead and bullets)
  const SVC = {
    474972: ['Stepping stones', 'An informal route through a garden.', ['Individual stones at agreed spacing', 'Stable footing and transitions']],
    474973: ['Paver walkway', 'A continuous paved route between spaces.', ['Prepared base and restrained edges', 'Coordinated pavers and finished joints']],
    474962: ['Surface refresh', 'For a sound gravel base that needs an improved surface.', ['Retain the suitable base', 'Top up and finish the surface']],
    474963: ['New installation', 'For a new gravel area on bare or prepared ground.', ['Define the excavation and base', 'Place and finish gravel for the intended use']],
    474964: ['Reconstruction', 'For a surface or base that has failed.', ['Remove unsuitable material and inspect the ground', 'Rebuild the agreed base and finish']],
  };
  const api = { A, SVC, card(fam, t) { return (A[fam] || {})[t] || null; }, intro(fam) { return (A[fam] || {}).intro || ''; }, lead(fam) { return (A[fam] || {}).lead || ''; }, excl(fam, t) { return ((A[fam] || {})[t] || [])[3] || ''; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCA = api;
})(typeof self !== 'undefined' ? self : this);
