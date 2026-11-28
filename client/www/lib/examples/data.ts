export interface AppMetadata {
  slug: string;
  title: string;
  linesOfCode: string;
  tags: string[];
  description: string;
  shortDescription: string;
  screenshot: string;
  githubUrl: string;
  youtubeVideoId?: string;
  platform: 'web' | 'mobile';
}

const mobileChatDescription = `
A real-time chat app showing the basics of using React Native with InstantDB.

In this tutorial, Beto walks through how to set up InstantDB in a React Native project, define a schema, write queries and transactions, and build a fully functional chat experience with instant syncing across devices.
`.trim();

const appBuilderDescription = `
A mobile app that builds other mobile apps!

In this tutorial, Simon builds on core InstantDB concepts and shows how to use Storage for uploading assets and the Platform API for programmatically spinning up databases.
`.trim();

const stroopwafelDescription = `
A multiplayer brain game live in the App Store.

Based on the stroop effect, players have to quickly identify the color of the word being shown, which can be different from the word itself. The game uses presence and permission features to create a competitive multiplayer experience!
`.trim();

// SidekickDB: the todos, microblog and chat entries linked to Instant's
// instant-examples repository and are removed.
export const appMetas: AppMetadata[] = [
  {
    slug: 'mobile-chat',
    title: 'Real-time Chat',
    linesOfCode: '~400',
    tags: ['Basics', 'Schema', 'Queries', 'Transactions'],
    description: mobileChatDescription,
    shortDescription:
      'Build a real-time chat app with React Native and InstantDB',
    screenshot: '/img/showcase/mobile_chat_preview.jpg',
    githubUrl: 'https://github.com/betomoedano/instant-realtime-chat',
    youtubeVideoId: 'jyVR5NDjNJ4',
    platform: 'mobile',
  },
  {
    slug: 'app-builder',
    title: 'App Builder',
    linesOfCode: '~500',
    tags: ['Storage', 'Platform API'],
    description: appBuilderDescription,
    shortDescription:
      'Build a self-building app with React Native and InstantDB',
    screenshot: '/img/showcase/app_builder_preview.jpg',
    githubUrl: 'https://github.com/Galaxies-dev/app-builder',
    youtubeVideoId: 'HRACNTmikZI',
    platform: 'mobile',
  },
  {
    slug: 'stroopwafel',
    title: 'Multiplayer Brain Game',
    linesOfCode: '~2000',
    tags: ['Full App', 'Presence', 'Permissions'],
    description: stroopwafelDescription,
    shortDescription:
      'A casual multiplayer brain game leveraging presence and permission features',
    screenshot: '/img/showcase/stroopwafel_preview.png',
    githubUrl: 'https://github.com/jsventures/stroopwafel',
    platform: 'mobile',
  },
];

export const webMetas = appMetas.filter((a) => a.platform === 'web');
export const mobileMetas = appMetas.filter((a) => a.platform === 'mobile');
