import 'dotenv/config';
import express from 'express';
import {
  ButtonStyleTypes,
  InteractionResponseFlags,
  InteractionResponseType,
  InteractionType,
  MessageComponentTypes,
  verifyKeyMiddleware,
} from 'discord-interactions';
import { getRandomEmoji, DiscordRequest } from './utils.js';
import { Client, GatewayIntentBits } from 'discord.js';
import fetch from 'node-fetch';
import OpenAI from "openai";

const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GOOGLE_CSE_ID = process.env.GOOGLE_CSE_ID;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

/// An App for handling the /test command

// Create an express app
const app = express();
// Get port, or default to 3000
const PORT = process.env.PORT || 3000;

/**
 * Interactions endpoint URL where Discord will send HTTP requests
 * Parse request body and verifies incoming requests using discord-interactions package
 */
app.post('/interactions', verifyKeyMiddleware(process.env.PUBLIC_KEY), async function (req, res) {
  // Interaction id, type and data
  const { id, type, data } = req.body;

  /**
   * Handle verification requests
   */
  if (type === InteractionType.PING) {
    return res.send({ type: InteractionResponseType.PONG });
  }

  /**
   * Handle slash command requests
   * See https://discord.com/developers/docs/interactions/application-commands#slash-commands
   */
  if (type === InteractionType.APPLICATION_COMMAND) {
    const { name } = data;

    // "test" command
    if (name === 'test') {
      // Send a message into the channel where command was triggered from
      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              // Fetches a random emoji to send from a helper function
              content: `Hello, world! ${getRandomEmoji()}`
            }
          ]
        },
      });
    }

    console.error(`Unknown command: ${name}`);
    return res.status(400).json({ error: 'Unknown command' });
  }

  console.error('Unknown interaction type', type);
  return res.status(400).json({ error: 'Unknown interaction type' });
});

app.listen(PORT, () => {
  console.log('Listening on port', PORT);
});

/// A client for handling user questions and providing an AI summary

const openaiClient = new OpenAI({
  apiKey: OPENAI_API_KEY
});

async function googleCustomSearch(query) {
  try {
    const url = `https://www.googleapis.com/customsearch/v1?key=${GOOGLE_API_KEY}&cx=${GOOGLE_CSE_ID}&q=${encodeURIComponent(query)}`;
    const response = await fetch(url);

    if (!response.ok) {
      // Throw an error with the status and text
      const errorText = await response.text();
      throw new Error(`Google API error: ${response.status} ${response.statusText} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error in googleCustomSearch:', error);
    return null;
  }
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers // Needed to check user roles
    ]
});

client.on('messageCreate', async (message) => {
    try {
        // Ignore bot messages
        if (message.author.bot) return;

        // Make sure it's in a guild (not a DM)
        if (!message.guild) return;

        // Fetch the full member object to access roles
        const member = await message.guild.members.fetch(message.author.id);

        // Check if the member has the "Quizmaster" role
        const hasQuizmasterRole = member.roles.cache.some(role => role.name === 'Quizmaster');

        // Check if the message contains a "?"
        if (hasQuizmasterRole && message.content.includes('?')) {
            // await message.channel.send("I'm ready to answer that question!");

            const query = message.content;

            console.log('Query from %s: %s', message.author.tag, query);

            // Call Google Custom Search API
            const searchResults = await googleCustomSearch(query);

            if (searchResults == null) {
                console.log('Error getting search results');
                return;
            }

           // Extract snippets or summaries
           const snippets = searchResults.items.map(item => item.snippet).join('\n');

           // Use OpenAI API to summarize
           const summary = await openaiClient.chat.completions.create({
           model: 'gpt-4o-mini',
           messages: [
             { role: 'system', content: 'You are a helpful assistant.' },
             { role: 'user', content: `Summarize these search snippets:\n${snippets}` },
             ],
           });

          // Reply to the user
          message.reply(summary.choices[0].message.content);
        }
    } catch (error) {
        console.error('Error:', error);
    }
});

// Start the the client
client.login(process.env.DISCORD_TOKEN);