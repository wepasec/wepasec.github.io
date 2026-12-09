const fs = require("fs");
const path = require("path");
const { eleventyImageTransformPlugin } = require("@11ty/eleventy-img");

module.exports = function (eleventyConfig) {
  const isProd = process.env.ELEVENTY_ENV === "production";
  // Pass through static assets
  eleventyConfig.addPassthroughCopy("./src/assets/images");
  eleventyConfig.addPassthroughCopy("./src/assets/style.css");
  eleventyConfig.addPassthroughCopy("./src/assets/homepage.js");
  eleventyConfig.addPassthroughCopy("./src/assets/popup.js");
  eleventyConfig.addPassthroughCopy("./src/assets/secret.js");
  eleventyConfig.addPassthroughCopy("./src/assets/signup.js");

  // Pass through additional assets outside of production builds
  if (!isProd) {
    eleventyConfig.addPassthroughCopy("src/assets/dev");
  } else {
    // Transform any <img> or <picture> with eleventy-img
    eleventyConfig.addPlugin(eleventyImageTransformPlugin);
  }

  // Function builds, filters, and sorts an events collection
  function buildEvents(collectionApi) {
    let events = collectionApi.getFilteredByGlob("./src/events/*.md");

    // Force case-sensitivity for event images:
    // otherwise Windows/Mac builds succeed but deploy (from Linux) fails
    for (const { data, inputPath } of events) {
      if (!data.image) continue;
      const dir = path.join("src", path.dirname(data.image));
      if (!fs.readdirSync(dir).includes(path.basename(data.image))) {
        throw new Error(`${inputPath}: image "${data.image}" not found (filename case must match)`);
      }
    }
    
    // For production, filter out draft/test events
    if (isProd) {
      events = events.filter(e => e.data.draft !== true);
    }
    return events;
  }

  // Build upcoming events collection
  eleventyConfig.addCollection("upcomingevents", api =>
    buildEvents(api)
      .filter(e => e.data.upcoming)
      .sort((a, b) => new Date(a.data.date) - new Date(b.data.date))
  );

  // Build past events collection
  eleventyConfig.addCollection("pastevents", api =>
    buildEvents(api)
      .filter(e => !e.data.upcoming)
      .sort((a, b) => new Date(b.data.date) - new Date(a.data.date))
  );

  return {
    dir: {
      input: "src",
      output: "dist",
    },
  };
};
