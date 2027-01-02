const LodeWebviewPlugin = {
  activate(context) {
    ImageGrids.activate(context);
    ImageSearch.activate(context);
    const markup = Markup.activate(context);
    const optimizer = ImageOptimizer.activate(context);
    return () => { markup?.(); optimizer?.(); };
  },
};
