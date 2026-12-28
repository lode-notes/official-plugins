const LodeWebviewPlugin = {
  activate(context) {
    ImageGrids.activate(context);
    return ImageOptimizer.activate(context);
  },
};
