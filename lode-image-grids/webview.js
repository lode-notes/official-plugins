const LodeWebviewPlugin = {
  activate(context) {
    ImageGrids.activate(context);
    ImageSearch.activate(context);
    return ImageOptimizer.activate(context);
  },
};
