// server.js - Pure Face Matching Service
const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

// Utility functions
function calculateEuclideanDistance(desc1, desc2) {
  if (!desc1 || !desc2 || desc1.length !== desc2.length) {
    throw new Error("Invalid descriptors: length mismatch or null");
  }

  let sum = 0;
  for (let i = 0; i < desc1.length; i++) {
    sum += Math.pow(desc1[i] - desc2[i], 2);
  }
  return Math.sqrt(sum);
}

function distanceToSimilarity(distance) {
  const threshold = 0.6;
  if (distance >= threshold) return 0;
  return Math.max(0, Math.round((1 - distance / threshold) * 100));
}

function validateDescriptor(desc) {
  if (!Array.isArray(desc)) {
    throw new Error("Descriptor must be an array");
  }
  if (desc.length === 0) {
    throw new Error("Descriptor array cannot be empty");
  }
  if (!desc.every((num) => typeof num === "number")) {
    throw new Error("Descriptor must contain only numbers");
  }
}

// 1. Compare two faces
app.post("/api/faces/compare", (req, res) => {
  try {
    const { descriptor1, descriptor2 } = req.body;

    validateDescriptor(descriptor1);
    validateDescriptor(descriptor2);

    const distance = calculateEuclideanDistance(descriptor1, descriptor2);
    const similarity = distanceToSimilarity(distance);

    res.json({
      success: true,
      match: distance < 0.6,
      similarity: similarity, // 0-100%
      distance: parseFloat(distance.toFixed(4)),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

// 2. Find best match from multiple faces
app.post("/api/faces/find-match", (req, res) => {
  try {
    const { targetDescriptor, candidates } = req.body;

    validateDescriptor(targetDescriptor);

    if (!Array.isArray(candidates)) {
      throw new Error("Candidates must be an array");
    }

    let bestMatch = null;
    let bestSimilarity = 0;
    let bestDistance = Infinity;

    candidates.forEach((candidate) => {
      try {
        validateDescriptor(candidate.descriptor);
        const distance = calculateEuclideanDistance(
          targetDescriptor,
          candidate.descriptor
        );
        const similarity = distanceToSimilarity(distance);

        if (distance < bestDistance) {
          bestDistance = distance;
          bestSimilarity = similarity;
          bestMatch = candidate.id;
        }
      } catch (error) {
        console.warn(
          `Skipping invalid candidate ${candidate.id}:`,
          error.message
        );
      }
    });

    res.json({
      success: true,
      bestMatch: bestMatch,
      similarity: bestSimilarity,
      distance: parseFloat(bestDistance.toFixed(4)),
      matchFound: bestDistance < 0.6,
      candidatesChecked: candidates.length,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

// 3. Bulk compare (multiple comparisons)
app.post("/api/faces/bulk-compare", (req, res) => {
  try {
    const { comparisons } = req.body;

    if (!Array.isArray(comparisons)) {
      throw new Error("Comparisons must be an array");
    }

    const results = comparisons.map((comp) => {
      try {
        validateDescriptor(comp.descriptor1);
        validateDescriptor(comp.descriptor2);

        const distance = calculateEuclideanDistance(
          comp.descriptor1,
          comp.descriptor2
        );
        return {
          id1: comp.id1,
          id2: comp.id2,
          similarity: distanceToSimilarity(distance),
          distance: parseFloat(distance.toFixed(4)),
          match: distance < 0.6,
          success: true,
        };
      } catch (error) {
        return {
          id1: comp.id1,
          id2: comp.id2,
          error: error.message,
          success: false,
        };
      }
    });

    res.json({
      success: true,
      results,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    service: "Face Matching API",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// Get service info
app.get("/api/info", (req, res) => {
  res.json({
    service: "Face Matching Microservice",
    description: "Pure face descriptor comparison service",
    endpoints: [
      "POST /api/faces/compare - Compare two descriptors",
      "POST /api/faces/find-match - Find best match from candidates",
      "POST /api/faces/bulk-compare - Multiple comparisons",
      "GET /api/health - Health check",
    ],
    threshold: 0.6, // Euclidean distance threshold for match
    similarityScale: "0-100%",
  });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log("🎯 Face Matching Service running on port", PORT);
  console.log("📡 Endpoints:");
  console.log("   POST http://localhost:" + PORT + "/api/faces/compare");
  console.log("   POST http://localhost:" + PORT + "/api/faces/find-match");
  console.log("   POST http://localhost:" + PORT + "/api/faces/bulk-compare");
  console.log("   GET  http://localhost:" + PORT + "/api/health");
});
