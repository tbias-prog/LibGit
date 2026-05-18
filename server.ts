import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // AI Endpoint for analyzing purpose and assigning section analytics
  app.post("/api/analyze-purpose", async (req, res) => {
    const { purpose } = req.body;
    if (!purpose) return res.status(400).json({ error: "Purpose is required" });

    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Analyze the following library visit purpose and categorize it into one of these zones: 'Quiet Zone', 'Research Area', 'Tech Lab', 'Social Space', or 'Default'.
        
        Purpose: "${purpose}"
        
        Return JSON format: { "category": string, "priority": number (1-5), "needsSpecificEquipment": boolean }`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              priority: { type: Type.NUMBER },
              needsSpecificEquipment: { type: Type.BOOLEAN }
            },
            required: ["category", "priority", "needsSpecificEquipment"]
          }
        }
      });

      res.json(JSON.parse(response.text || "{}"));
    } catch (error) {
      console.error("Gemini Error:", error);
      res.status(500).json({ error: "AI processing failed" });
    }
  });

  // Occupancy Analytics Endpoint
  app.post("/api/occupancy-analytics", async (req, res) => {
    const { logs } = req.body; // Expecting array of purpose strings from recent logs
    
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Given these student visit purposes: ${JSON.stringify(logs)}, 
        summarize the current library demand trends and suggest which section needs more staff or space.
        
        Return JSON format: { "summary": string, "hotspot": string, "recommendations": string[] }`,
        config: {
          responseMimeType: "application/json"
        }
      });
      res.json(JSON.parse(response.text || "{}"));
    } catch (error) {
      res.status(500).json({ error: "AI Analytics failed" });
    }
  });

  // Vite middleware
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
