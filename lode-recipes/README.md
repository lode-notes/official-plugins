# Recipe Cards

On desktop or mobile, enable Recipe Cards and grant project read access for its Markdown renderer. Open a note containing this block in preview.

```plugin:lode-tools.recipes/card
Lemon pancakes
Servings: 4
1 1/2 | cups flour
3/4 | cup milk
2 | eggs
Salt to taste
---
Whisk the ingredients and cook on a hot skillet.
```

Begin with the title and a whole-number serving count from 1 to 999. Put each ingredient on its own line. Use a `|` between the quantity and the ingredient, including its unit. Quantities can be integers, decimals, fractions, or mixed numbers. Plain ingredient lines and directions stay the same when you scale. Put optional directions after a line containing only `---`.

Use the serving buttons in preview to scale from the recipe's original quantities or reset the card. The chosen count is temporary and the Markdown stays unchanged.

In the plugin's settings, choose how many servings each button press adds or removes (1, 2, or 4). Scaled quantities can use six significant digits or round to two or three decimal places. Small nonzero amounts keep extra precision if rounding would display zero.

Run `npm test` and `npm run build` in this directory to check and package the plugin. The package and catalog entry are written to `dist/`.
