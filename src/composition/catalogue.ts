// Framework catalogue and runtime naming (reports/code-composition-spec.md §4.5).
// A reviewed list: adding or changing an entry raises CATALOGUE_VERSION, which makes the snapshot pass re-read manifests.

export const CATALOGUE_VERSION = 2; // 2: Web API names only, no 'xamarin' entry, unversioned names, ABP as web

export type Ecosystem = 'npm' | 'nuget' | 'msbuild' | 'pypi' | 'maven' | 'go' | 'cargo' | 'composer' | 'rubygems' | 'pub';
export type FrameworkCategory = 'web' | 'ui' | 'mobile' | 'desktop' | 'data' | 'test' | 'platform' | 'tooling';

/**
 * One dependency read from a manifest. `msbuild` carries project-level facts as pseudo dependencies:
 * `Sdk:Microsoft.NET.Sdk.Web`, `UseMaui`, `UseWPF`, `UseWindowsForms`, `Reference:System.Web.Mvc`.
 */
export interface Dependency { ecosystem: Ecosystem; name: string; version: string | null }

interface Entry {
  id: string;
  name: string;
  category: FrameworkCategory;
  match: { ecosystem: Ecosystem; names?: string[]; prefixes?: string[] }[];
}

const npm = (...names: string[]) => ({ ecosystem: 'npm' as const, names });
const nuget = (names: string[] = [], prefixes: string[] = []) => ({ ecosystem: 'nuget' as const, names, prefixes });
const msbuild = (...names: string[]) => ({ ecosystem: 'msbuild' as const, names });
const pypi = (...names: string[]) => ({ ecosystem: 'pypi' as const, names });
const pub = (...names: string[]) => ({ ecosystem: 'pub' as const, names });

const ENTRIES: Entry[] = [
  // JavaScript and TypeScript
  { id: 'react', name: 'React', category: 'ui', match: [npm('react')] },
  { id: 'nextjs', name: 'Next.js', category: 'web', match: [npm('next')] },
  { id: 'vue', name: 'Vue', category: 'ui', match: [npm('vue')] },
  { id: 'nuxt', name: 'Nuxt', category: 'web', match: [npm('nuxt')] },
  { id: 'angular', name: 'Angular', category: 'ui', match: [npm('@angular/core')] },
  { id: 'angularjs', name: 'AngularJS', category: 'ui', match: [npm('angular')] },
  { id: 'svelte', name: 'Svelte', category: 'ui', match: [npm('svelte')] },
  { id: 'react-native', name: 'React Native', category: 'mobile', match: [npm('react-native')] },
  { id: 'expo', name: 'Expo', category: 'mobile', match: [npm('expo')] },
  { id: 'ionic', name: 'Ionic', category: 'mobile', match: [npm('@ionic/angular', '@ionic/react', '@ionic/vue', '@ionic/core')] },
  { id: 'electron', name: 'Electron', category: 'desktop', match: [npm('electron')] },
  { id: 'express', name: 'Express', category: 'web', match: [npm('express')] },
  { id: 'nestjs', name: 'NestJS', category: 'web', match: [npm('@nestjs/core')] },
  { id: 'fastify', name: 'Fastify', category: 'web', match: [npm('fastify')] },
  { id: 'jquery', name: 'jQuery', category: 'ui', match: [npm('jquery')] },
  { id: 'bootstrap', name: 'Bootstrap', category: 'ui', match: [npm('bootstrap'), nuget(['bootstrap'])] },
  { id: 'tailwind', name: 'Tailwind CSS', category: 'ui', match: [npm('tailwindcss')] },
  { id: 'redux', name: 'Redux', category: 'ui', match: [npm('redux', '@reduxjs/toolkit')] },
  { id: 'prisma', name: 'Prisma', category: 'data', match: [npm('prisma', '@prisma/client')] },
  { id: 'typeorm', name: 'TypeORM', category: 'data', match: [npm('typeorm')] },
  { id: 'mongoose', name: 'Mongoose', category: 'data', match: [npm('mongoose')] },
  { id: 'sequelize', name: 'Sequelize', category: 'data', match: [npm('sequelize')] },
  { id: 'socketio', name: 'Socket.IO', category: 'web', match: [npm('socket.io', 'socket.io-client')] },
  { id: 'vite', name: 'Vite', category: 'tooling', match: [npm('vite')] },
  { id: 'webpack', name: 'webpack', category: 'tooling', match: [npm('webpack')] },
  { id: 'jest', name: 'Jest', category: 'test', match: [npm('jest')] },
  { id: 'vitest', name: 'Vitest', category: 'test', match: [npm('vitest')] },
  { id: 'cypress', name: 'Cypress', category: 'test', match: [npm('cypress')] },
  { id: 'playwright', name: 'Playwright', category: 'test', match: [npm('@playwright/test', 'playwright')] },
  // .NET
  { id: 'aspnetcore', name: 'ASP.NET Core', category: 'web',
    match: [nuget([], ['Microsoft.AspNetCore.']), msbuild('Sdk:Microsoft.NET.Sdk.Web', 'Sdk:Microsoft.NET.Sdk.Razor')] },
  { id: 'aspnet-mvc', name: 'ASP.NET MVC', category: 'web', match: [nuget(['Microsoft.AspNet.Mvc']), msbuild('Reference:System.Web.Mvc')] },
  // Exact names: Microsoft.AspNet.WebApi.Client is an HTTP client library, also used outside Web API.
  { id: 'aspnet-webapi', name: 'ASP.NET Web API', category: 'web', match: [nuget(['Microsoft.AspNet.WebApi', 'Microsoft.AspNet.WebApi.Core',
    'Microsoft.AspNet.WebApi.WebHost', 'Microsoft.AspNet.WebApi.Owin', 'Microsoft.AspNet.WebApi.Cors'])] },
  { id: 'blazor', name: 'Blazor', category: 'ui',
    match: [nuget([], ['Microsoft.AspNetCore.Components.WebAssembly']), msbuild('Sdk:Microsoft.NET.Sdk.BlazorWebAssembly')] },
  { id: 'signalr', name: 'SignalR', category: 'web', match: [nuget(['Microsoft.AspNet.SignalR'], ['Microsoft.AspNetCore.SignalR']), npm('@microsoft/signalr')] },
  { id: 'efcore', name: 'Entity Framework Core', category: 'data', match: [nuget([], ['Microsoft.EntityFrameworkCore'])] },
  { id: 'ef6', name: 'Entity Framework', category: 'data', match: [nuget(['EntityFramework'])] },
  { id: 'dapper', name: 'Dapper', category: 'data', match: [nuget(['Dapper'])] },
  { id: 'abp', name: 'ABP / ASP.NET Zero', category: 'web', match: [nuget([], ['Abp.', 'Volo.Abp.']), nuget(['Abp'])] },
  { id: 'automapper', name: 'AutoMapper', category: 'tooling', match: [nuget([], ['AutoMapper'])] },
  { id: 'mediatr', name: 'MediatR', category: 'tooling', match: [nuget([], ['MediatR'])] },
  { id: 'hangfire', name: 'Hangfire', category: 'platform', match: [nuget([], ['Hangfire'])] },
  { id: 'identityserver', name: 'IdentityServer', category: 'platform', match: [nuget(['IdentityServer4', 'Duende.IdentityServer'], ['IdentityServer4.'])] },
  { id: 'azure-functions', name: 'Azure Functions', category: 'platform',
    match: [nuget(['Microsoft.NET.Sdk.Functions'], ['Microsoft.Azure.Functions.Worker', 'Microsoft.Azure.WebJobs'])] },
  { id: 'xamarin-forms', name: 'Xamarin.Forms', category: 'mobile', match: [nuget(['Xamarin.Forms'])] },
  // Native Xamarin without Forms shows as the Xamarin.Android / Xamarin.iOS runtime (TargetFramework), not as a framework row.
  { id: 'maui', name: '.NET MAUI', category: 'mobile', match: [msbuild('UseMaui'), nuget([], ['Microsoft.Maui.'])] },
  { id: 'dotnet-worker', name: '.NET Worker Service', category: 'platform', match: [msbuild('Sdk:Microsoft.NET.Sdk.Worker')] },
  { id: 'serilog', name: 'Serilog', category: 'tooling', match: [nuget([], ['Serilog'])] },
  { id: 'wpf', name: 'WPF', category: 'desktop', match: [msbuild('UseWPF')] },
  { id: 'winforms', name: 'Windows Forms', category: 'desktop', match: [msbuild('UseWindowsForms')] },
  { id: 'xunit', name: 'xUnit', category: 'test', match: [nuget(['xunit'])] },
  { id: 'nunit', name: 'NUnit', category: 'test', match: [nuget(['NUnit'])] },
  { id: 'mstest', name: 'MSTest', category: 'test', match: [nuget(['MSTest.TestFramework'])] },
  // Python
  { id: 'django', name: 'Django', category: 'web', match: [pypi('django')] },
  { id: 'django-rest', name: 'Django REST framework', category: 'web', match: [pypi('djangorestframework')] },
  { id: 'flask', name: 'Flask', category: 'web', match: [pypi('flask')] },
  { id: 'fastapi', name: 'FastAPI', category: 'web', match: [pypi('fastapi')] },
  { id: 'streamlit', name: 'Streamlit', category: 'ui', match: [pypi('streamlit')] },
  { id: 'pandas', name: 'pandas', category: 'data', match: [pypi('pandas')] },
  { id: 'numpy', name: 'NumPy', category: 'data', match: [pypi('numpy')] },
  { id: 'scikit-learn', name: 'scikit-learn', category: 'data', match: [pypi('scikit-learn', 'sklearn')] },
  { id: 'pytorch', name: 'PyTorch', category: 'data', match: [pypi('torch')] },
  { id: 'tensorflow', name: 'TensorFlow', category: 'data', match: [pypi('tensorflow')] },
  { id: 'sqlalchemy', name: 'SQLAlchemy', category: 'data', match: [pypi('sqlalchemy')] },
  { id: 'celery', name: 'Celery', category: 'platform', match: [pypi('celery')] },
  { id: 'langchain', name: 'LangChain', category: 'platform', match: [pypi('langchain'), npm('langchain')] },
  { id: 'pytest', name: 'pytest', category: 'test', match: [pypi('pytest')] },
  // Java and Kotlin
  { id: 'spring-boot', name: 'Spring Boot', category: 'web', match: [{ ecosystem: 'maven', prefixes: ['org.springframework.boot:'] }] },
  { id: 'spring', name: 'Spring', category: 'web', match: [{ ecosystem: 'maven', prefixes: ['org.springframework:'] }] },
  { id: 'hibernate', name: 'Hibernate', category: 'data', match: [{ ecosystem: 'maven', prefixes: ['org.hibernate'] }] },
  { id: 'android', name: 'Android SDK', category: 'mobile',
    match: [{ ecosystem: 'maven', names: ['com.android.application', 'com.android.library'], prefixes: ['com.android.tools.build:', 'androidx.'] }] },
  { id: 'kotlin-android', name: 'Kotlin for Android', category: 'mobile',
    match: [{ ecosystem: 'maven', names: ['org.jetbrains.kotlin.android', 'kotlin-android'], prefixes: ['org.jetbrains.kotlin:kotlin-android'] }] },
  { id: 'jetpack-compose', name: 'Jetpack Compose', category: 'ui', match: [{ ecosystem: 'maven', prefixes: ['androidx.compose.'] }] },
  { id: 'junit', name: 'JUnit', category: 'test', match: [{ ecosystem: 'maven', names: ['junit:junit'], prefixes: ['org.junit'] }] },
  // Go, Rust, PHP, Ruby
  { id: 'gin', name: 'Gin', category: 'web', match: [{ ecosystem: 'go', names: ['github.com/gin-gonic/gin'] }] },
  { id: 'echo', name: 'Echo', category: 'web', match: [{ ecosystem: 'go', prefixes: ['github.com/labstack/echo'] }] },
  { id: 'fiber', name: 'Fiber', category: 'web', match: [{ ecosystem: 'go', prefixes: ['github.com/gofiber/fiber'] }] },
  { id: 'actix', name: 'Actix Web', category: 'web', match: [{ ecosystem: 'cargo', names: ['actix-web'] }] },
  { id: 'axum', name: 'Axum', category: 'web', match: [{ ecosystem: 'cargo', names: ['axum'] }] },
  { id: 'tokio', name: 'Tokio', category: 'platform', match: [{ ecosystem: 'cargo', names: ['tokio'] }] },
  { id: 'laravel', name: 'Laravel', category: 'web', match: [{ ecosystem: 'composer', names: ['laravel/framework'] }] },
  { id: 'symfony', name: 'Symfony', category: 'web', match: [{ ecosystem: 'composer', prefixes: ['symfony/'] }] },
  { id: 'rails', name: 'Ruby on Rails', category: 'web', match: [{ ecosystem: 'rubygems', names: ['rails'] }] },
  // Dart and Flutter. pubspec readers emit `flutter` for `flutter: sdk: flutter`.
  { id: 'flutter', name: 'Flutter', category: 'mobile', match: [pub('flutter')] },
  { id: 'riverpod', name: 'Riverpod', category: 'ui', match: [pub('riverpod', 'flutter_riverpod', 'hooks_riverpod')] },
  { id: 'bloc', name: 'Bloc', category: 'ui', match: [pub('bloc', 'flutter_bloc')] },
  { id: 'provider', name: 'Provider', category: 'ui', match: [pub('provider')] },
  { id: 'getx', name: 'GetX', category: 'ui', match: [pub('get')] },
  { id: 'dio', name: 'Dio', category: 'tooling', match: [pub('dio')] },
  // Cross-ecosystem platforms
  { id: 'firebase', name: 'Firebase', category: 'platform',
    match: [npm('firebase', 'firebase-admin'), pub('firebase_core'), nuget(['FirebaseAdmin']), pypi('firebase-admin')] },
  { id: 'supabase', name: 'Supabase', category: 'platform', match: [npm('@supabase/supabase-js'), pub('supabase_flutter'), pypi('supabase')] }
];

const byId = new Map(ENTRIES.map(entry => [entry.id, entry]));

/** Catalogue IDs matched by one dependency. Names compare case-insensitively (NuGet and PyPI are case-insensitive). */
export function matchFrameworks(dependency: Dependency): string[] {
  const name = dependency.name.toLowerCase();
  return ENTRIES.filter(entry => entry.match.some(rule => rule.ecosystem === dependency.ecosystem && (
    rule.names?.some(n => n.toLowerCase() === name) || rule.prefixes?.some(p => name.startsWith(p.toLowerCase()))
  ))).map(entry => entry.id);
}

export function framework(id: string): { id: string; name: string; category: FrameworkCategory } | null {
  const entry = byId.get(id);
  return entry ? { id: entry.id, name: entry.name, category: entry.category } : null;
}

/** First whole number in a version spec ("^18.2.0" → 18, "~> 7.1" → 7), or null. */
export function majorVersion(spec: string | null): number | null {
  const match = /\d+/.exec(spec ?? '');
  return match ? Number(match[0]) : null;
}

/**
 * Raw runtime values, as the snapshot pass stores them:
 * `tfm:<moniker>` (TargetFramework), `netfx:v4.7.2` (TargetFrameworkVersion), `dotnet-sdk:<version>` (global.json),
 * `node:<range>`, `python:<range>`, `dart:<range>`, `go:<version>`, `php:<range>`.
 * Returns a display label and the platform used to detect upgrades, or null for values that name no runtime.
 */
export function runtimeLabel(raw: string): { label: string; platform: string } | null {
  const colon = raw.indexOf(':');
  const kind = raw.slice(0, colon);
  const value = raw.slice(colon + 1).trim();
  if (kind === 'netfx') {
    // Xamarin.Android projects reuse TargetFrameworkVersion for the Android API level (v10.0, v13.0).
    const v = /^v?([1-4](?:\.\d+)+)$/.exec(value)?.[1];
    return v ? { label: `.NET Framework ${v}`, platform: '.NET' } : null;
  }
  if (kind === 'tfm') {
    const tfm = value.toLowerCase();
    if (/^monoandroid/.test(tfm)) return { label: 'Xamarin.Android', platform: '.NET' };
    if (/^xamarin\.?ios/.test(tfm)) return { label: 'Xamarin.iOS', platform: '.NET' };
    let m = /^net(\d)(\d)(\d)?$/.exec(tfm); // net48, net472, net45
    if (m) return { label: `.NET Framework ${m[1]}.${m[2]}${m[3] ? '.' + m[3] : ''}`, platform: '.NET' };
    m = /^netcoreapp(\d+\.\d+)$/.exec(tfm);
    if (m) return { label: `.NET Core ${m[1]}`, platform: '.NET' };
    m = /^netstandard(\d+\.\d+)$/.exec(tfm);
    if (m) return { label: `.NET Standard ${m[1]}`, platform: '.NET Standard' };
    m = /^net(\d+)\.\d+(?:-.*)?$/.exec(tfm); // net8.0, net8.0-android
    if (m) return { label: `.NET ${m[1]}`, platform: '.NET' };
    return null;
  }
  if (kind === 'dotnet-sdk') return null; // the SDK builds many targets; TargetFramework names the runtime
  const major = majorVersion(value);
  const names: Record<string, string> = { node: 'Node.js', python: 'Python', dart: 'Dart', go: 'Go', php: 'PHP' };
  if (!names[kind] || major === null) return null;
  const minor = kind === 'python' || kind === 'go' ? /\d+\.(\d+)/.exec(value)?.[1] : undefined;
  return { label: `${names[kind]} ${major}${minor ? '.' + minor : ''}`, platform: names[kind] };
}
