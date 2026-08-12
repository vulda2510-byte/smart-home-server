'use strict';
/**
 * 30 công thức demo.
 *
 * `author`   : username có sẵn trong DB hoặc `key` của người dùng demo.
 *              CHỈ chọn tài khoản trả phí/admin - trong ứng dụng, quyền đăng
 *              bài suy ra từ giá gói (canAuthor = planPrice > 0), nên để một
 *              tài khoản Free đứng tên bài viết là dữ liệu tự mâu thuẫn.
 * `plan`     : null = miễn phí; 2 = cần Premium; 3 = cần VIP.
 *              (id lấy từ bảng membership_plans, KHÔNG ghi cứng tên gói.)
 * `image`    : chỉ dùng bốn tệp CÓ THẬT trong public/images/recipes.
 *              null = để trống, giao diện tự hiện ô giữ chỗ - thà để trống
 *              còn hơn trỏ vào đường dẫn không tồn tại.
 * `cat`      : slug danh mục CÓ SẴN trong bảng categories.
 * `tags`     : slug thẻ; thẻ chưa có sẽ được tạo (xem tags.data.js).
 * `ing`      : [tên, số lượng, đơn vị, ghi chú?]
 * `daysAgo`  : mốc created_at, tính lùi từ ngày chạy seeder.
 */

const IMG = {
  wagyu: '/images/recipes/wagyu.jpg',
  carbonara: '/images/recipes/carbonara.jpg',
  bruschetta: '/images/recipes/bruschetta.jpg',
  quinoa: '/images/recipes/quinoa.jpg'
};

const recipes = [
  {
    slug: 'whipped-ricotta-crostini-with-hot-honey', title: 'Whipped Ricotta Crostini with Hot Honey',
    cat: 'appetizers', author: 'marco_rossi', difficulty: 'Easy', prep: 15, cook: 8, servings: 6,
    plan: null, image: IMG.bruschetta, featured: true, daysAgo: 6,
    desc: 'Ricotta whipped until it turns silky, piled onto griddled sourdough and finished with chilli-infused honey. It takes twenty minutes and reliably disappears first at any table.',
    tags: ['quick-easy', 'beginner-friendly'],
    ing: [['Whole Milk Ricotta', 250, 'g'], ['Sourdough Loaf', 0.5, 'loaf', 'cut into 1.5cm slices'], ['Runny Honey', 3, 'tbsp'], ['Chilli Flakes', 1, 'tsp'], ['Lemon', 1, 'piece', 'zest only'], ['Extra Virgin Olive Oil', 2, 'tbsp'], ['Flaky Sea Salt', 1, 'tsp']],
    steps: [
      'Warm the honey with the chilli flakes in a small pan over the lowest heat for five minutes, then take it off and leave it to infuse.',
      'Beat the ricotta with the lemon zest and a pinch of salt for two full minutes until it loses its grain and turns glossy.',
      'Brush the sourdough with olive oil and griddle both sides until you have dark bar marks but a soft centre.',
      'Spread the ricotta thickly, spoon over the warm chilli honey and finish with flaky salt. Serve while the bread is still warm.'
    ]
  },
  {
    slug: 'smoked-paprika-patatas-bravas', title: 'Smoked Paprika Patatas Bravas',
    cat: 'appetizers', author: 'chef_user', difficulty: 'Medium', prep: 20, cook: 40, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 19,
    desc: 'Potatoes parboiled then roasted hard so the edges shatter, under a smoked paprika sauce that is cooked out properly rather than stirred together from a jar.',
    tags: ['vegetarian', 'comfort-food'],
    ing: [['Waxy Potatoes', 800, 'g', 'cut into 3cm cubes'], ['Smoked Paprika', 2, 'tsp'], ['Tinned Plum Tomatoes', 400, 'g'], ['Garlic', 3, 'clove'], ['Sherry Vinegar', 1, 'tbsp'], ['Olive Oil', 5, 'tbsp'], ['Bay Leaf', 1, 'piece']],
    steps: [
      'Boil the potato cubes in well salted water for eight minutes, drain and let them steam dry for ten. Dry potatoes are the whole trick.',
      'Roast at 220C in four tablespoons of oil for thirty minutes, turning once, until the edges are blistered.',
      'Meanwhile soften the garlic in the remaining oil, add the paprika off the heat so it does not scorch, then the tomatoes and bay leaf.',
      'Simmer the sauce for twenty minutes until it coats a spoon, blend smooth and sharpen with the sherry vinegar.',
      'Spoon the sauce over the hot potatoes just before serving so they stay crisp.'
    ]
  },
  {
    slug: 'roasted-tomato-and-fennel-soup', title: 'Roasted Tomato and Fennel Soup',
    cat: 'soups', author: 'daniel_okafor', difficulty: 'Easy', prep: 15, cook: 50, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 33,
    desc: 'Roasting the tomatoes before they ever meet liquid concentrates them instead of diluting them. Fennel adds a sweetness that means you can skip the sugar most recipes sneak in.',
    tags: ['vegan', 'healthy'],
    ing: [['Ripe Tomatoes', 1, 'kg', 'halved'], ['Fennel Bulb', 1, 'piece', 'sliced'], ['Onion', 1, 'piece'], ['Garlic', 4, 'clove'], ['Vegetable Stock', 500, 'ml'], ['Olive Oil', 3, 'tbsp'], ['Fresh Basil', 20, 'g']],
    steps: [
      'Toss the tomatoes, fennel, onion and unpeeled garlic in oil and roast at 200C for forty minutes until edges char.',
      'Squeeze the garlic out of its skins and tip everything into a pot with the stock.',
      'Simmer ten minutes, then blend until completely smooth. Pass through a sieve if you want it restaurant-smooth.',
      'Stir in torn basil off the heat and check the salt twice - roasted tomato soup needs more than you expect.'
    ]
  },
  {
    slug: 'miso-butter-corn-chowder', title: 'Miso Butter Corn Chowder',
    cat: 'soups', author: 'mei_tanaka', difficulty: 'Medium', prep: 20, cook: 35, servings: 4,
    plan: 2, image: null, featured: false, daysAgo: 12,
    desc: 'A chowder built on a corn-cob stock, finished with white miso whisked into cold butter. Deeply savoury without any cream at all.',
    tags: ['vegetarian', 'comfort-food'],
    ing: [['Sweetcorn Cobs', 4, 'piece'], ['White Miso Paste', 2, 'tbsp'], ['Unsalted Butter', 60, 'g', 'cold, cubed'], ['Floury Potatoes', 300, 'g', 'diced'], ['Leek', 1, 'piece'], ['Spring Onion', 3, 'piece'], ['Black Pepper', 1, 'tsp']],
    steps: [
      'Strip the kernels from the cobs, then simmer the bare cobs in 1.2 litres of water for twenty five minutes. Discard the cobs.',
      'Sweat the sliced leek in a little of the butter until soft but not coloured, add the potatoes and the corn stock.',
      'Simmer fifteen minutes until the potato is tender, then add the kernels for a final three minutes only.',
      'Whisk the miso with a ladle of hot broth until smooth, return it to the pot off the heat, then beat in the cold butter cube by cube.',
      'Finish with sliced spring onion and a lot of coarse black pepper.'
    ]
  },
  {
    slug: 'charred-broccoli-and-almond-salad', title: 'Charred Broccoli and Almond Salad',
    cat: 'salads', author: 'noah_bennett', difficulty: 'Easy', prep: 10, cook: 15, servings: 4,
    plan: null, image: IMG.quinoa, featured: false, daysAgo: 27,
    desc: 'Broccoli taken well past the point most people stop cooking it, so the florets catch and go nutty. Toasted almonds and a lemon-anchovy dressing do the rest.',
    tags: ['healthy', 'quick-easy'],
    ing: [['Broccoli', 500, 'g', 'cut into long florets'], ['Flaked Almonds', 60, 'g'], ['Anchovy Fillets', 4, 'piece'], ['Lemon', 1, 'piece'], ['Garlic', 1, 'clove'], ['Olive Oil', 4, 'tbsp'], ['Chilli Flakes', 0.5, 'tsp']],
    steps: [
      'Get a heavy pan properly hot. Add the broccoli in one layer with two tablespoons of oil and leave it alone for four minutes.',
      'Turn once, add a splash of water and cover for three minutes so the stems cook through.',
      'Toast the almonds dry in a separate pan until they smell like biscuits, then tip them straight out.',
      'Mash the anchovies with the garlic, whisk in the remaining oil and the lemon juice.',
      'Dress the warm broccoli, scatter the almonds and chilli, and serve at room temperature.'
    ]
  },
  {
    slug: 'shaved-fennel-and-blood-orange-salad', title: 'Shaved Fennel and Blood Orange Salad',
    cat: 'salads', author: 'chloe_dubois', difficulty: 'Easy', prep: 15, cook: 0, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 44,
    desc: 'Three ingredients doing almost all the work. The only technique that matters is slicing the fennel thin enough that it goes translucent.',
    tags: ['vegan', 'quick-easy', 'healthy'],
    ing: [['Fennel Bulb', 2, 'piece'], ['Blood Orange', 3, 'piece'], ['Black Olives', 60, 'g', 'pitted'], ['Extra Virgin Olive Oil', 3, 'tbsp'], ['Flaky Sea Salt', 1, 'tsp']],
    steps: [
      'Slice the fennel on a mandoline as thinly as you dare, then drop it into iced water for ten minutes so it curls and crisps.',
      'Segment the oranges over a bowl to catch every drop of juice.',
      'Whisk the caught juice with the olive oil and a good pinch of salt.',
      'Drain and dry the fennel thoroughly, then toss everything together at the last possible moment.'
    ]
  },
  {
    slug: 'braised-short-rib-with-red-wine-and-star-anise', title: 'Braised Short Rib with Red Wine and Star Anise',
    cat: 'main-courses', author: 'chef_james', difficulty: 'Hard', prep: 30, cook: 240, servings: 6,
    plan: 3, image: IMG.wagyu, featured: true, daysAgo: 9,
    desc: 'Four hours at a bare tremble, one star anise, and a sauce reduced until it is almost a glaze. This is the dish to cook when you want the room to go quiet.',
    tags: ['comfort-food', 'dinner'],
    ing: [['Beef Short Rib', 2, 'kg', 'bone in'], ['Red Wine', 750, 'ml'], ['Star Anise', 1, 'piece'], ['Beef Stock', 1, 'l'], ['Carrot', 2, 'piece'], ['Onion', 2, 'piece'], ['Tomato Purée', 2, 'tbsp'], ['Plain Flour', 2, 'tbsp']],
    steps: [
      'Season the ribs heavily and leave them uncovered in the fridge overnight. Dry meat browns, wet meat steams.',
      'Sear on every face in a heavy casserole until genuinely dark, not golden. Remove and set aside.',
      'Brown the diced vegetables in the same fat, stir in the tomato purée and flour and cook out for two minutes.',
      'Deglaze with the wine, reduce it by half, then return the ribs with the stock and the single star anise.',
      'Cover and cook at 140C for four hours, until a spoon goes through the meat with no resistance.',
      'Lift the ribs out, strain the liquid, skim the fat and reduce hard until it coats the back of a spoon. Return the meat to warm through.'
    ]
  },
  {
    slug: 'chicken-thighs-with-preserved-lemon-and-olives', title: 'Chicken Thighs with Preserved Lemon and Olives',
    cat: 'main-courses', author: 'daniel_okafor', difficulty: 'Medium', prep: 20, cook: 45, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 21,
    desc: 'A one-pan tagine-adjacent braise that needs no special equipment. The preserved lemon is not optional - it is the entire personality of the dish.',
    tags: ['dinner', 'high-protein'],
    ing: [['Chicken Thighs', 8, 'piece', 'bone in, skin on'], ['Preserved Lemon', 1, 'piece'], ['Green Olives', 100, 'g'], ['Onion', 2, 'piece'], ['Ground Cumin', 2, 'tsp'], ['Chicken Stock', 300, 'ml'], ['Fresh Coriander', 20, 'g']],
    steps: [
      'Brown the thighs skin side down in a dry pan for eight minutes without moving them. Pour off most of the rendered fat.',
      'Soften the sliced onion in the remaining fat, add the cumin and cook until fragrant.',
      'Return the chicken skin side up, add the stock, cover and cook at 180C for thirty minutes.',
      'Uncover, scatter over the chopped preserved lemon rind and the olives, and give it fifteen more minutes to crisp the skin.',
      'Finish with a lot of coriander and taste before adding any salt - the olives and lemon bring plenty.'
    ]
  },
  {
    slug: 'lamb-shoulder-with-anchovy-and-rosemary', title: 'Lamb Shoulder with Anchovy and Rosemary',
    cat: 'main-courses', author: 'chef_james', difficulty: 'Medium', prep: 20, cook: 300, servings: 6,
    plan: 2, image: null, featured: false, daysAgo: 38,
    desc: 'Anchovies pushed into the meat five hours before eating. Nobody tastes fish; everybody asks what makes it taste so much like lamb.',
    tags: ['comfort-food', 'dinner'],
    ing: [['Lamb Shoulder', 2.2, 'kg', 'bone in'], ['Anchovy Fillets', 8, 'piece'], ['Rosemary', 4, 'sprig'], ['Garlic', 6, 'clove'], ['White Wine', 250, 'ml'], ['Olive Oil', 2, 'tbsp']],
    steps: [
      'Make deep incisions all over the shoulder and push in an anchovy, a garlic sliver and a rosemary tip in each.',
      'Rub with oil and pepper. No salt - the anchovies handle it.',
      'Roast uncovered at 220C for thirty minutes to set the crust.',
      'Add the wine to the tin, cover tightly with foil and drop to 150C for four and a half hours.',
      'Rest for thirty minutes before pulling it apart with two forks. Skim the tin juices and pour them back over.'
    ]
  },
  {
    slug: 'pan-seared-scallops-with-brown-butter', title: 'Pan-Seared Scallops with Brown Butter',
    cat: 'seafood', author: 'lucas_ferreira', difficulty: 'Hard', prep: 10, cook: 8, servings: 2,
    plan: 3, image: null, featured: true, daysAgo: 4,
    desc: 'Ninety seconds a side and not a moment more. The window between perfect and rubber is smaller here than almost anywhere else in cooking.',
    tags: ['seafood', 'quick-easy'],
    ing: [['King Scallops', 8, 'piece', 'roe off, muscle removed'], ['Unsalted Butter', 50, 'g'], ['Capers', 1, 'tbsp'], ['Lemon', 1, 'piece'], ['Flat Leaf Parsley', 10, 'g'], ['Sunflower Oil', 1, 'tbsp']],
    steps: [
      'Pat the scallops completely dry and leave them on kitchen paper for ten minutes. Any surface water and you will never get colour.',
      'Heat the oil until it just shimmers. Lay the scallops down clockwise so you know which to turn first.',
      'Ninety seconds, turn, thirty seconds, then add the butter and baste continuously as it foams and browns.',
      'Off the heat, add the capers and a squeeze of lemon - it will spit. Spoon everything over and eat immediately.'
    ]
  },
  {
    slug: 'salt-baked-sea-bass', title: 'Salt-Baked Sea Bass',
    cat: 'seafood', author: 'lucas_ferreira', difficulty: 'Medium', prep: 20, cook: 30, servings: 2,
    plan: null, image: null, featured: false, daysAgo: 30,
    desc: 'A kilo of salt, two egg whites and a whole fish. The crust steams the fish in its own moisture and comes off in one dramatic piece at the table.',
    tags: ['seafood', 'healthy'],
    ing: [['Whole Sea Bass', 800, 'g', 'gutted, scales on'], ['Coarse Sea Salt', 1.2, 'kg'], ['Egg White', 2, 'piece'], ['Lemon', 1, 'piece', 'sliced'], ['Fresh Thyme', 4, 'sprig'], ['Extra Virgin Olive Oil', 2, 'tbsp']],
    steps: [
      'Leave the scales on. They protect the flesh from the salt - this is the one time you do not scale a fish.',
      'Mix the salt with the egg whites and a splash of water until it holds like wet sand.',
      'Spread a 1cm bed of salt on a tray, lay the fish on it, stuff the cavity with lemon and thyme, then pack the rest of the salt over the top.',
      'Bake at 200C for twenty five minutes, then rest for five.',
      'Crack the crust with the back of a knife, lift it away whole, and peel the skin off before lifting the fillets.'
    ]
  },
  {
    slug: 'garlic-butter-prawns-with-white-wine', title: 'Garlic Butter Prawns with White Wine',
    cat: 'seafood', author: 'marco_rossi', difficulty: 'Easy', prep: 10, cook: 10, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 52,
    desc: 'Twelve minutes from fridge to table. Keep the shells on while they cook and the sauce ends up tasting like it simmered for an hour.',
    tags: ['seafood', 'quick-easy', 'high-protein'],
    ing: [['Raw King Prawns', 500, 'g', 'shell on'], ['Garlic', 5, 'clove', 'sliced'], ['Dry White Wine', 150, 'ml'], ['Unsalted Butter', 60, 'g'], ['Flat Leaf Parsley', 15, 'g'], ['Chilli Flakes', 0.5, 'tsp']],
    steps: [
      'Fry the garlic gently in half the butter until it just turns pale gold. Burnt garlic is bitter and unrecoverable.',
      'Raise the heat, add the prawns in one layer and cook two minutes a side until they curl.',
      'Pour in the wine and let it bubble hard for ninety seconds to cook off the alcohol.',
      'Off the heat, swirl in the remaining cold butter to thicken, then add the parsley and chilli.'
    ]
  },
  {
    slug: 'cacio-e-pepe-done-properly', title: 'Cacio e Pepe Done Properly',
    cat: 'pasta-rice', author: 'marco_rossi', difficulty: 'Hard', prep: 5, cook: 15, servings: 2,
    plan: 2, image: IMG.carbonara, featured: true, daysAgo: 15,
    desc: 'Three ingredients and an extremely narrow margin for error. The cheese must never meet direct heat, and the water must be starchy enough to hold the emulsion together.',
    tags: ['pasta', 'vegetarian'],
    ing: [['Tonnarelli', 200, 'g'], ['Pecorino Romano', 120, 'g', 'finely grated'], ['Black Peppercorns', 2, 'tsp', 'coarsely cracked'], ['Coarse Sea Salt', 1, 'tbsp']],
    steps: [
      'Use only two thirds the usual amount of water so it ends up thick with starch. Salt it, but less than normal - pecorino is salty.',
      'Toast the cracked pepper in a dry pan for thirty seconds until it smells sharp, then add a ladle of pasta water and let it reduce.',
      'Cook the pasta two minutes short of the packet time and drag it straight into the pepper pan.',
      'Take the pan completely off the heat. Wait thirty seconds. Only then add the pecorino, a handful at a time, tossing hard.',
      'Loosen with pasta water until the sauce coats and slides. If it splits, the pan was too hot - start the cheese again in a bowl.'
    ]
  },
  {
    slug: 'mushroom-and-thyme-risotto', title: 'Mushroom and Thyme Risotto',
    cat: 'pasta-rice', author: 'chloe_dubois', difficulty: 'Medium', prep: 15, cook: 35, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 41,
    desc: 'The stock goes in hot, one ladle at a time, and the pan never stops moving. Dried porcini in the stock is what separates this from every disappointing risotto.',
    tags: ['vegetarian', 'comfort-food'],
    ing: [['Arborio Rice', 300, 'g'], ['Chestnut Mushrooms', 400, 'g', 'sliced'], ['Dried Porcini', 20, 'g'], ['Vegetable Stock', 1.2, 'l'], ['Dry White Wine', 150, 'ml'], ['Parmesan Cheese', 80, 'g'], ['Unsalted Butter', 50, 'g'], ['Fresh Thyme', 6, 'sprig']],
    steps: [
      'Soak the porcini in 300ml boiling water for twenty minutes, then add both the mushrooms and their strained liquid to the stock and keep it at a bare simmer.',
      'Fry the fresh mushrooms hard in batches so they colour rather than stew. Set aside.',
      'Toast the rice in butter for two minutes until the grains turn translucent at the edges, then add the wine and stir until it disappears.',
      'Add stock a ladle at a time, stirring, waiting for each to be absorbed. This takes eighteen minutes and cannot be rushed.',
      'Beat in the cold butter and parmesan off the heat, cover for two minutes, then stir once more and serve loose enough to move on the plate.'
    ]
  },
  {
    slug: 'lemon-and-pea-orzo', title: 'Lemon and Pea Orzo',
    cat: 'pasta-rice', author: 'noah_bennett', difficulty: 'Easy', prep: 5, cook: 15, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 24,
    desc: 'One pan, fifteen minutes, and the kind of dish that gets requested again on Wednesday. Frozen peas are genuinely better here than fresh.',
    tags: ['quick-easy', 'family', 'vegetarian'],
    ing: [['Orzo', 300, 'g'], ['Frozen Peas', 200, 'g'], ['Lemon', 1, 'piece'], ['Vegetable Stock', 700, 'ml'], ['Parmesan Cheese', 50, 'g'], ['Unsalted Butter', 30, 'g'], ['Fresh Mint', 10, 'g']],
    steps: [
      'Toast the dry orzo in the butter for two minutes until it smells nutty.',
      'Add the hot stock all at once and simmer, stirring now and then, for nine minutes.',
      'Stir in the frozen peas straight from the bag for the final two minutes.',
      'Off the heat, add lemon zest and juice, the parmesan and torn mint. It should be a little looser than you think - it tightens on the plate.'
    ]
  },
  {
    slug: 'crispy-gnocchi-with-sage-butter', title: 'Crispy Gnocchi with Sage Butter',
    cat: 'pasta-rice', author: 'marco_rossi', difficulty: 'Easy', prep: 5, cook: 12, servings: 2,
    plan: null, image: null, featured: false, daysAgo: 58,
    desc: 'Skip the boiling entirely. Shop-bought gnocchi go straight into a hot pan and come out with a crust like a roast potato.',
    tags: ['quick-easy', 'vegetarian', 'comfort-food'],
    ing: [['Potato Gnocchi', 400, 'g'], ['Unsalted Butter', 60, 'g'], ['Fresh Sage', 12, 'leaf'], ['Parmesan Cheese', 40, 'g'], ['Black Pepper', 1, 'tsp']],
    steps: [
      'Do not boil the gnocchi. Put them straight into a hot dry pan with a little butter, in one layer.',
      'Leave them untouched for four minutes until the underside is deep gold, then toss and give them three more.',
      'Push them to one side, add the rest of the butter and the sage leaves, and let the butter foam and brown.',
      'Toss everything together, grate over the parmesan and finish with pepper.'
    ]
  },
  {
    slug: 'roasted-cauliflower-steaks-with-tahini', title: 'Roasted Cauliflower Steaks with Tahini',
    cat: 'vegetarian', author: 'priya_raman', difficulty: 'Easy', prep: 15, cook: 35, servings: 2,
    plan: null, image: null, featured: false, daysAgo: 17,
    desc: 'Cut thick through the core so the slices hold together, then roast until the edges are nearly black. Tahini loosened with iced water turns pale and pourable.',
    tags: ['vegetarian', 'healthy'],
    ing: [['Cauliflower', 1, 'piece'], ['Tahini', 3, 'tbsp'], ['Lemon', 1, 'piece'], ['Ground Cumin', 1, 'tsp'], ['Pomegranate Seeds', 50, 'g'], ['Olive Oil', 3, 'tbsp'], ['Garlic', 1, 'clove']],
    steps: [
      'Trim the leaves but keep the core intact, then cut two 3cm steaks from the middle of the cauliflower.',
      'Rub with oil and cumin, season, and roast at 220C for thirty five minutes, turning once.',
      'Whisk the tahini with the garlic and lemon juice - it will seize and look ruined. Keep adding iced water a spoon at a time until it goes pale and smooth.',
      'Pour the tahini over the hot steaks and scatter with pomegranate.'
    ]
  },
  {
    slug: 'halloumi-and-courgette-fritters', title: 'Halloumi and Courgette Fritters',
    cat: 'vegetarian', author: 'priya_raman', difficulty: 'Easy', prep: 20, cook: 15, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 47,
    desc: 'The whole recipe hinges on one step most people skip: salting and wringing out the courgette. Do it and you get fritters, skip it and you get soup.',
    tags: ['vegetarian', 'quick-easy'],
    ing: [['Courgette', 500, 'g', 'coarsely grated'], ['Halloumi', 150, 'g', 'grated'], ['Plain Flour', 80, 'g'], ['Egg', 2, 'piece'], ['Fresh Mint', 15, 'g'], ['Spring Onion', 4, 'piece'], ['Sunflower Oil', 4, 'tbsp']],
    steps: [
      'Salt the grated courgette and leave it in a colander for twenty minutes, then squeeze it out in a clean tea towel. You should lose a surprising amount of water.',
      'Mix with the halloumi, flour, beaten egg, chopped mint and spring onion. The batter should just hold together.',
      'Fry heaped spoonfuls in shallow oil for three minutes a side, flattening slightly with the back of the spoon.',
      'Drain on a rack, not paper, so the undersides stay crisp.'
    ]
  },
  {
    slug: 'smoky-black-bean-and-sweet-potato-chilli', title: 'Smoky Black Bean and Sweet Potato Chilli',
    cat: 'vegan', author: 'priya_raman', difficulty: 'Easy', prep: 15, cook: 45, servings: 6,
    plan: null, image: null, featured: false, daysAgo: 35,
    desc: 'A chilli that does not spend the whole time apologising for having no meat. Chipotle and a square of dark chocolate give it the depth it needs.',
    tags: ['vegan', 'healthy', 'family'],
    ing: [['Black Beans', 800, 'g', 'two tins, drained'], ['Sweet Potato', 600, 'g', 'diced'], ['Chipotle Paste', 2, 'tbsp'], ['Tinned Plum Tomatoes', 400, 'g'], ['Dark Chocolate', 15, 'g'], ['Ground Cumin', 2, 'tsp'], ['Onion', 2, 'piece'], ['Red Pepper', 2, 'piece']],
    steps: [
      'Soften the onion and pepper slowly for ten minutes - this is where the sweetness comes from.',
      'Add the cumin and chipotle and fry for a minute until the paste darkens.',
      'Add the sweet potato, tomatoes and 300ml water, and simmer covered for twenty five minutes.',
      'Stir in the beans and the chocolate and cook uncovered for ten more minutes until it thickens.',
      'Rest it off the heat for fifteen minutes before serving. It genuinely improves.'
    ]
  },
  {
    slug: 'crispy-tofu-with-peanut-and-lime', title: 'Crispy Tofu with Peanut and Lime',
    cat: 'vegan', author: 'mei_tanaka', difficulty: 'Medium', prep: 25, cook: 20, servings: 4,
    plan: 2, image: null, featured: false, daysAgo: 11,
    desc: 'Pressed, cornflour-coated and fried hard, so the tofu holds its crunch even under the sauce. The lime goes in at the very end or it turns dull.',
    tags: ['vegan', 'high-protein'],
    ing: [['Firm Tofu', 450, 'g'], ['Cornflour', 4, 'tbsp'], ['Peanut Butter', 3, 'tbsp'], ['Soy Sauce', 3, 'tbsp'], ['Lime', 2, 'piece'], ['Maple Syrup', 1, 'tbsp'], ['Sunflower Oil', 4, 'tbsp'], ['Fresh Coriander', 15, 'g']],
    steps: [
      'Press the tofu between two boards under something heavy for twenty minutes, then tear it into rough chunks rather than cubing it - torn edges crisp better.',
      'Toss in cornflour and a good pinch of salt until every face is dusted.',
      'Fry in shallow hot oil, turning only when each side has released itself from the pan, about eight minutes total.',
      'Whisk the peanut butter, soy and maple with four tablespoons of warm water until pourable.',
      'Coat the tofu at the last second, then finish with lime juice and coriander.'
    ]
  },
  {
    slug: 'dark-chocolate-and-olive-oil-mousse', title: 'Dark Chocolate and Olive Oil Mousse',
    cat: 'desserts', author: 'olivia_hart', difficulty: 'Medium', prep: 25, cook: 5, servings: 6,
    plan: 3, image: null, featured: true, daysAgo: 7,
    desc: 'No cream and no butter. Good olive oil gives it a texture closer to ganache and a faint peppery finish that stops it being cloying.',
    tags: ['dessert', 'vegetarian'],
    ing: [['Dark Chocolate', 200, 'g', '70 percent'], ['Extra Virgin Olive Oil', 80, 'ml'], ['Egg', 4, 'piece', 'separated'], ['Caster Sugar', 60, 'g'], ['Flaky Sea Salt', 0.5, 'tsp']],
    steps: [
      'Melt the chocolate over barely simmering water, then take it off and beat in the olive oil until glossy.',
      'Beat the yolks in one at a time. The mixture will thicken and may look grainy - keep going.',
      'Whisk the whites to soft peaks, add the sugar in three goes and whisk to a firm, shiny meringue.',
      'Fold a third of the whites in to slacken the base, then fold in the rest in two additions. Stop the moment the streaks go.',
      'Chill four hours and finish with flaky salt just before serving.'
    ]
  },
  {
    slug: 'burnt-basque-cheesecake', title: 'Burnt Basque Cheesecake',
    cat: 'desserts', author: 'olivia_hart', difficulty: 'Easy', prep: 15, cook: 50, servings: 8,
    plan: 2, image: null, featured: false, daysAgo: 26,
    desc: 'The one cheesecake you are supposed to burn. No base, no water bath, no cracks to worry about - the cracks are the point.',
    tags: ['dessert', 'baking'],
    ing: [['Cream Cheese', 900, 'g', 'room temperature'], ['Caster Sugar', 300, 'g'], ['Egg', 5, 'piece'], ['Double Cream', 350, 'ml'], ['Plain Flour', 30, 'g'], ['Vanilla Extract', 1, 'tsp']],
    steps: [
      'Line a 23cm tin with two overlapping sheets of baking paper, letting them crumple and stand well above the rim.',
      'Beat the cream cheese and sugar smooth, then add the eggs one at a time, scraping down between each.',
      'Fold in the cream, sifted flour and vanilla. Do not whip air into it.',
      'Bake at 220C for fifty minutes until the top is genuinely dark brown and the centre still wobbles like a set custard.',
      'Cool completely in the tin. It will sink dramatically - that is correct.'
    ]
  },
  {
    slug: 'salted-caramel-poached-pears', title: 'Salted Caramel Poached Pears',
    cat: 'desserts', author: 'chloe_dubois', difficulty: 'Medium', prep: 15, cook: 40, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 49,
    desc: 'Pears poached in their own caramel rather than wine. The syrup reduces down to a sauce so good you will want it on everything else that week.',
    tags: ['dessert'],
    ing: [['Firm Pears', 4, 'piece', 'peeled, stalks on'], ['Caster Sugar', 200, 'g'], ['Double Cream', 150, 'ml'], ['Unsalted Butter', 30, 'g'], ['Flaky Sea Salt', 1, 'tsp'], ['Vanilla Extract', 1, 'tsp']],
    steps: [
      'Melt the sugar dry in a wide pan without stirring, swirling only, until it turns the colour of an old penny.',
      'Take it off the heat and add 400ml hot water very carefully - it will erupt. Stir until the caramel dissolves again.',
      'Stand the pears in the liquid, cover, and poach at the barest simmer for thirty minutes, turning twice.',
      'Lift the pears out and reduce the syrup by half, then whisk in the cream, butter, vanilla and salt.',
      'Serve warm with the sauce spooned over.'
    ]
  },
  {
    slug: 'no-knead-overnight-focaccia', title: 'No-Knead Overnight Focaccia',
    cat: 'baking', author: 'olivia_hart', difficulty: 'Easy', prep: 20, cook: 25, servings: 8,
    plan: null, image: null, featured: true, daysAgo: 14,
    desc: 'Twelve hours in the fridge does all the work kneading would have done. Dimple it hard with wet fingers and be generous with the oil in the tin.',
    tags: ['baking', 'beginner-friendly', 'vegan'],
    ing: [['Strong White Flour', 500, 'g'], ['Fast Action Yeast', 7, 'g'], ['Fine Sea Salt', 10, 'g'], ['Extra Virgin Olive Oil', 80, 'ml'], ['Fresh Rosemary', 4, 'sprig'], ['Flaky Sea Salt', 1, 'tsp']],
    steps: [
      'Mix the flour, yeast, fine salt and 400ml cold water into a shaggy, wet dough. No kneading at all.',
      'Cover and refrigerate for at least twelve hours, up to twenty four.',
      'Pour 40ml oil into a deep tray, tip the dough in and fold it over itself three times. Leave at room temperature for two hours until it relaxes to the corners.',
      'Oil your fingers and press straight down to the base all over, then scatter with rosemary and flaky salt.',
      'Bake at 230C for twenty five minutes. Lift a corner - the base should be as golden as the top.'
    ]
  },
  {
    slug: 'brown-butter-chocolate-chip-cookies', title: 'Brown Butter Chocolate Chip Cookies',
    cat: 'baking', author: 'olivia_hart', difficulty: 'Medium', prep: 25, cook: 12, servings: 16,
    plan: null, image: null, featured: false, daysAgo: 20,
    desc: 'Browning the butter and then resting the dough overnight are the two steps that turn a decent cookie into one people ask about. Both are just waiting.',
    tags: ['baking', 'dessert', 'family'],
    ing: [['Unsalted Butter', 225, 'g'], ['Light Brown Sugar', 200, 'g'], ['Caster Sugar', 100, 'g'], ['Egg', 2, 'piece'], ['Plain Flour', 320, 'g'], ['Dark Chocolate', 250, 'g', 'chopped, not chips'], ['Bicarbonate of Soda', 1, 'tsp'], ['Flaky Sea Salt', 1, 'tsp']],
    steps: [
      'Brown the butter until the solids are hazelnut coloured and it smells of toffee, then cool it to room temperature.',
      'Beat with both sugars for three minutes, then add the eggs one at a time.',
      'Fold in the flour, bicarbonate and chopped chocolate. Chopping rather than using chips gives you the shards and puddles.',
      'Rest the dough in the fridge overnight. This is not optional if you want the flavour.',
      'Bake golf-ball portions at 180C for eleven to twelve minutes. Pull them while the centres still look underdone and salt them immediately.'
    ]
  },
  {
    slug: 'seeded-soda-bread', title: 'Seeded Soda Bread',
    cat: 'baking', author: 'olivia_hart', difficulty: 'Easy', prep: 10, cook: 40, servings: 8,
    plan: null, image: null, featured: false, daysAgo: 55,
    desc: 'No yeast, no proving, no kneading. From cupboard to cooling rack in under an hour, which makes it the loaf worth actually learning.',
    tags: ['baking', 'beginner-friendly', 'quick-easy'],
    ing: [['Wholemeal Flour', 350, 'g'], ['Plain Flour', 150, 'g'], ['Bicarbonate of Soda', 1, 'tsp'], ['Buttermilk', 400, 'ml'], ['Mixed Seeds', 60, 'g'], ['Fine Sea Salt', 1, 'tsp']],
    steps: [
      'Mix all the dry ingredients thoroughly - the bicarbonate must be evenly distributed or you get bitter pockets.',
      'Pour in the buttermilk and bring it together with one hand, in about twelve seconds. Handle it as little as you possibly can.',
      'Shape into a round on a floured tray and cut a deep cross most of the way through.',
      'Bake at 200C for forty minutes. It is done when the base sounds hollow.',
      'Cool on a rack, uncovered, or the crust goes soft.'
    ]
  },
  {
    slug: 'shakshuka-with-feta-and-dill', title: 'Shakshuka with Feta and Dill',
    cat: 'breakfast', author: 'daniel_okafor', difficulty: 'Easy', prep: 10, cook: 25, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 23,
    desc: 'Cook the sauce far longer than feels necessary before the eggs go anywhere near it. Thin shakshuka is the most common and most avoidable mistake.',
    tags: ['breakfast', 'vegetarian', 'family'],
    ing: [['Tinned Plum Tomatoes', 800, 'g'], ['Red Pepper', 2, 'piece'], ['Egg', 6, 'piece'], ['Feta Cheese', 100, 'g'], ['Ground Cumin', 2, 'tsp'], ['Smoked Paprika', 1, 'tsp'], ['Onion', 1, 'piece'], ['Fresh Dill', 15, 'g']],
    steps: [
      'Fry the sliced pepper and onion for ten minutes until they collapse and start to caramelise.',
      'Add the spices, cook for one minute, then the tomatoes, crushed by hand.',
      'Simmer for fifteen minutes until the sauce is thick enough to hold a channel when you drag a spoon through it.',
      'Make wells, crack in the eggs, cover and cook for six minutes for set whites and running yolks.',
      'Crumble over the feta and scatter with dill off the heat.'
    ]
  },
  {
    slug: 'overnight-oats-with-toasted-hazelnut', title: 'Overnight Oats with Toasted Hazelnut',
    cat: 'breakfast', author: 'noah_bennett', difficulty: 'Easy', prep: 10, cook: 5, servings: 2,
    plan: null, image: IMG.quinoa, featured: false, daysAgo: 61,
    desc: 'Toasting the oats before they soak is the difference between breakfast and wallpaper paste. Five minutes tonight, nothing at all tomorrow.',
    tags: ['breakfast', 'healthy', 'quick-easy'],
    ing: [['Rolled Oats', 100, 'g'], ['Hazelnuts', 40, 'g'], ['Greek Yoghurt', 200, 'g'], ['Whole Milk', 150, 'ml'], ['Runny Honey', 2, 'tbsp'], ['Ground Cinnamon', 0.5, 'tsp']],
    steps: [
      'Toast the oats dry in a pan for four minutes until they smell like biscuits, then tip them out to cool.',
      'Toast the hazelnuts, rub the skins off in a tea towel and chop roughly.',
      'Stir the cooled oats with the yoghurt, milk, honey and cinnamon and refrigerate overnight.',
      'Loosen with a splash of milk in the morning and add the nuts at the last moment so they stay crunchy.'
    ]
  },
  {
    slug: 'iced-vietnamese-style-coffee', title: 'Iced Vietnamese-Style Coffee',
    cat: 'drinks', author: 'mei_tanaka', difficulty: 'Easy', prep: 5, cook: 5, servings: 1,
    plan: null, image: null, featured: false, daysAgo: 29,
    desc: 'Strong dark-roast coffee dripped straight onto condensed milk, then poured over ice all at once. The order of operations is the entire recipe.',
    tags: ['quick-easy', 'beginner-friendly'],
    ing: [['Dark Roast Coffee', 20, 'g', 'coarsely ground'], ['Condensed Milk', 3, 'tbsp'], ['Ice Cubes', 200, 'g']],
    steps: [
      'Spoon the condensed milk into the bottom of a heatproof glass. Do not stir it.',
      'Brew the coffee strong and let it drip directly onto the milk.',
      'Stir hard for fifteen seconds until fully combined and slightly foamy.',
      'Pour over a glass packed with ice in one motion, so it chills instantly rather than melting slowly.'
    ]
  },
  {
    slug: 'all-purpose-herb-salsa-verde', title: 'All-Purpose Herb Salsa Verde',
    cat: 'sauces-basics', author: 'chloe_dubois', difficulty: 'Easy', prep: 15, cook: 0, servings: 8,
    plan: null, image: null, featured: false, daysAgo: 37,
    desc: 'Chopped by hand, never blended - a food processor turns it into green sludge. Keeps a week and improves almost any grilled thing you own.',
    tags: ['sauces', 'quick-easy', 'vegan'],
    ing: [['Flat Leaf Parsley', 60, 'g'], ['Fresh Mint', 20, 'g'], ['Capers', 2, 'tbsp'], ['Anchovy Fillets', 4, 'piece'], ['Dijon Mustard', 1, 'tsp'], ['Red Wine Vinegar', 2, 'tbsp'], ['Extra Virgin Olive Oil', 150, 'ml'], ['Garlic', 1, 'clove']],
    steps: [
      'Chop the herbs, capers, anchovies and garlic together on a board until fine but still recognisable.',
      'Scrape into a bowl and stir in the mustard and vinegar.',
      'Add the oil slowly, stirring, until it is loose and spoonable rather than emulsified.',
      'Leave it thirty minutes before using and taste again - it needs the time to come together.'
    ]
  },
  {
    slug: 'twelve-hour-chicken-stock', title: 'Twelve-Hour Chicken Stock',
    cat: 'sauces-basics', author: 'chef_james', difficulty: 'Medium', prep: 20, cook: 720, servings: 12,
    plan: 2, image: null, featured: false, daysAgo: 64,
    desc: 'It must never boil. A single rolling boil emulsifies the fat into the liquid and you will never get it clear again.',
    tags: ['sauces', 'high-protein'],
    ing: [['Chicken Carcass', 2, 'piece'], ['Chicken Wings', 500, 'g'], ['Onion', 2, 'piece'], ['Carrot', 2, 'piece'], ['Celery Stick', 3, 'piece'], ['Bay Leaf', 2, 'piece'], ['Black Peppercorns', 1, 'tbsp']],
    steps: [
      'Roast the carcasses and wings at 220C for forty minutes until deeply browned. This is where the colour comes from.',
      'Cover with cold water by 5cm and bring slowly to 90C - small bubbles at the edge only, never a rolling boil.',
      'Skim the grey foam off in the first thirty minutes and then leave it alone.',
      'Add the vegetables and aromatics for the last two hours only, or they turn bitter.',
      'Strain through muslin without pressing the solids, then chill overnight and lift the set fat off the top.'
    ]
  },
  {
    slug: 'quick-pickled-red-onions', title: 'Quick Pickled Red Onions',
    cat: 'sauces-basics', author: 'noah_bennett', difficulty: 'Easy', prep: 10, cook: 5, servings: 10,
    plan: null, image: null, featured: false, daysAgo: 42,
    desc: 'Ready in thirty minutes, good for three weeks, and they make almost every sandwich and taco you will make this month noticeably better.',
    tags: ['sauces', 'quick-easy', 'vegan', 'beginner-friendly'],
    ing: [['Red Onion', 3, 'piece', 'very thinly sliced'], ['White Wine Vinegar', 200, 'ml'], ['Caster Sugar', 2, 'tbsp'], ['Fine Sea Salt', 2, 'tsp'], ['Black Peppercorns', 1, 'tsp'], ['Bay Leaf', 1, 'piece']],
    steps: [
      'Pack the sliced onion into a clean jar - tighter than feels sensible, it collapses as it pickles.',
      'Warm the vinegar with 100ml water, the sugar, salt and aromatics until everything dissolves. Do not boil it.',
      'Pour over the onions while still hot, pressing them under the liquid.',
      'They are usable in thirty minutes, properly good the next day, and keep three weeks refrigerated.'
    ]
  },
  {
    slug: 'winter-braise-work-in-progress', title: 'Winter Root Vegetable Braise',
    cat: 'vegetarian', author: 'daniel_okafor', difficulty: 'Medium', prep: 20, cook: 60, servings: 4,
    plan: null, image: null, featured: false, daysAgo: 3, status: 'draft',
    desc: 'Still testing the timings on this one - the swede and the parsnip refuse to finish at the same moment. Draft kept for the recipe workshop.',
    tags: ['vegetarian', 'comfort-food'],
    ing: [['Swede', 400, 'g'], ['Parsnip', 300, 'g'], ['Carrot', 300, 'g'], ['Vegetable Stock', 500, 'ml'], ['Unsalted Butter', 40, 'g'], ['Fresh Thyme', 4, 'sprig']],
    steps: [
      'Cut everything to the same size, roughly 3cm, then start the swede ten minutes before the rest.',
      'Brown in butter, add the stock and thyme, and braise covered at 170C.',
      'Uncover for the last fifteen minutes to reduce and glaze. Timings still being tested.'
    ]
  }
];

module.exports = { recipes, IMG };
