import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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
  } catch (error: any) {
    console.error("Gemini Error:", error);
    res.status(500).json({ error: "AI Analytics failed: " + error.message });
  }
}
