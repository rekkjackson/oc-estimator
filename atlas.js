/* Client-facing option cards from the Outside Concepts Service Reference (ATLAS), 30 Nov 2026.
   Per family and level: name, one-line description, bullets. Family intro shown above the options. */
(function (root) {
  const A = {
    patio: { intro: 'Compare slabs, Belgard pavers or natural flagstone, then choose the finish.',
      F: ['Utility slabs', 'A clean, simple terrace for everyday use.', ['Large-format utility slabs', 'A straightforward layout on a prepared base']],
      S: ['Standard paver patio', 'Choose a laying pattern and border for a classic paved sitting area.', ['Choice of paver and laying pattern', 'Edge restraints and finished joints']],
      P: ['Natural stone patio', 'Hand-fitted natural flagstone for a patio with real character.', ['San Juan Grey slate or Cowboy Coffee mica', 'Sand-set on a compacted base with polymeric joints']] },
    cleanup: { intro: 'Choose the finish you want. We measure the area, growth, access and waste separately. Loose leaves alone can be quoted as a leaf cleanup.',
      F: ['Seasonal tidy', 'For beds that mainly need their surface tidied.', ['Collect loose debris and isolated weeds', 'Tidy the named beds and adjacent hard surfaces']],
      S: ['Seasonal reset', 'For beds that need hands-on seasonal work.', ['Tidy, hand weed and cut back suitable perennials', 'Light shaping for shrubs listed in your quote']],
      P: ['Detailed reset', 'For a defined finish around the features you care about.', ['Seasonal reset plus grooming of named ornamentals', 'Detail the agreed bed edges and record completed areas']] },
    gardencare: { intro: 'We check the garden on the first visit. If it needs a reset, your proposal shows that one-time work separately from the regular visits.',
      F: ['Routine garden care', 'Keep agreed beds tidy between visits.', ['Hand weeding and loose litter collection', 'Deadheading and light tidying']],
      S: ['Seasonal garden care', 'Add seasonal attention to shrubs and perennials.', ['Routine garden care', 'Planned light shaping and perennial cutbacks']],
      P: ['Detailed ornamental care', 'Give priority gardens a more detailed finish.', ['Seasonal care plus ornamental grooming', 'Detail priority edges and leave a plant-condition note each visit']] },
    beds: { intro: 'The quote confirms bed size, mulch depth and any plants to be supplied.',
      F: ['Refresh the mulch', 'For an established bed that mostly needs a fresh surface.', ['Remove isolated weeds and litter', 'Spread mulch around existing plants']],
      S: ['Prepare and redefine', 'For beds with weeding to do and edges to restore.', ['Hand weed, lightly prepare and recut the natural edge', 'Install the specified mulch']],
      P: ['Renew the planting', 'For a bed that needs new plants as well as a reset.', ['Signature preparation and mulch', 'Agreed planting, initial watering and written aftercare']] },
    lawnreno: { intro: 'We confirm the measured area, suitable treatments, seed and establishment watering.',
      F: ['Aerate and overseed', 'Open the soil and introduce new grass seed.', ['Core aeration', 'Overseeding and specified seed']],
      S: ['Add topdressing', 'For suitable turf that would benefit from a light surface dressing.', ['Aeration and overseeding', 'Light topdressing on the agreed area']],
      P: ['Prepare tired turf', 'For thinning turf where thatch removal is suitable.', ['Dethatching before renovation', 'Aeration, overseeding and topdressing']] },
    irrcare: { intro: 'Annual plans cover one controller and up to six zones. Repairs, parts and extra zones are scoped separately.',
      F: ['Seasonal essentials', 'Professional startup and winterization bookend the watering season.', ['Two scheduled visits per year', 'Spring startup and fall winterization']],
      S: ['One summer check', 'A summer return visit adds an in-season system check.', ['Three scheduled visits per year', 'Startup, a summer check and winterization']],
      P: ['Two seasonal checks', 'Two in-season adjustments keep professional attention on the system as watering needs change.', ['Four scheduled visits per year', 'Startup, two seasonal checks and winterization']] },
    wall: { intro: 'Signature and Premier walls are built the same way; you are choosing the look. Signature is Allan Block AB Collection in Grey, a classic textured face. Premier is Keystone Compac SmoothStone, a smooth, modern finish. Walls over 1.2 m need an engineered design first.',
      F: ['Timber garden ties', 'For a small wall on a suitable site.', ['Timber ties with a prepared base and drainage', 'Standard scope up to 0.6 m high and 20 ft long']],
      S: ['Segmental block wall', 'A proven block wall with a classic textured face.', ['Allan Block AB Collection in Grey, aligned courses', 'Base, drainage and backfill to suit the system']],
      P: ['Smooth modern wall', 'The same solid build as Signature, finished in smooth, modern block.', ['Keystone Compac SmoothStone with matching coping', 'Same base, drainage and build standard as Signature']] },
    edging: { intro: 'The estimate confirms the measured length, alignment and site preparation.',
      F: ['Natural recut', 'A shaped soil line separates lawn and planting. Periodic recutting keeps the edge defined.', ['Recut the existing edge', 'Collect cut material and tidy the line']],
      S: ['Flexible edging', 'A continuous installed edge that follows curves.', ['Select the profile and line', 'Stake the edging in place']],
      P: ['Brick or paver border', 'A visible masonry detail around a bed or path.', ['Select brick or pavers', 'Prepare the base and install the restrained border']] },
    pad: { intro: 'The footprint and intended use determine the preparation. Structural foundations are assessed separately.',
      F: ['Compacted gravel', 'A practical base for an agreed shed or equipment use.', ['Prepare and compact the base', 'Finish the grade for the agreed footprint']],
      S: ['Paver finish', 'A hard, finished surface for a utility area.', ['Compacted base and bedding', 'Set the pavers and finish the edges']] },
  };
  // single services with their own ATLAS card (used as lead and bullets)
  const SVC = {
    474972: ['Stepping stones', 'An informal route through a garden.', ['Individual stones at agreed spacing', 'Stable footing and transitions']],
    474973: ['Paver walkway', 'A continuous paved route between spaces.', ['Prepared base and restrained edges', 'Coordinated pavers and finished joints']],
    474962: ['Surface refresh', 'For a sound gravel base that needs an improved surface.', ['Retain the suitable base', 'Top up and finish the surface']],
    474963: ['New installation', 'For a new gravel area on bare or prepared ground.', ['Define the excavation and base', 'Place and finish gravel for the intended use']],
    474964: ['Reconstruction', 'For a surface or base that has failed.', ['Remove unsuitable material and inspect the ground', 'Rebuild the agreed base and finish']],
  };
  const api = { A, SVC, card(fam, t) { return (A[fam] || {})[t] || null; }, intro(fam) { return (A[fam] || {}).intro || ''; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCA = api;
})(typeof self !== 'undefined' ? self : this);
