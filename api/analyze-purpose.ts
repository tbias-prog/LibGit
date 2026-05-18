import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, Type } from '@google/genai';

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
  } catch (error: any) {
    console.error("Gemini Error:", error);
    res.status(500).json({ error: "AI processing failed: " + error.message });
  }
}
